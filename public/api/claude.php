<?php
declare(strict_types=1);

// noplan free-Claude promo relay: the iOS app POSTs an Anthropic Messages API body; this file
// checks it, then forwards it to Anthropic with the owner's key (routing is at the bottom of this file).
// Stores nothing about people or prompts. Persisted state is one small JSON file,
// BASE_DIR/promo-data/usage.json (the account home, above public_html), holding today's date, today's
// dollar spend and per-address call counts, where the address is a salted hash, never the raw IP.
// It resets on the first request of each new day. Before forwarding, a worst-case cost (max_tokens at
// the output price plus the body's bytes / 3 at the input price) is reserved against the daily budget
// under the file lock; after the answer it is settled to the real cost (2xx), refunded (4xx, which
// Anthropic doesn't bill) or kept (5xx, timeout, network error). The lock is never held during the call.
// The pure helpers below are covered by scripts/promo-php-check.php (`pnpm check:php`).

const PROMO_MODEL = 'claude-sonnet-5-5';
const PROMO_MAX_TOKENS = 16000;
const PROMO_ALLOWED_KEYS = ['model', 'max_tokens', 'system', 'messages', 'tools', 'thinking', 'output_config', 'fallbacks'];
const PROMO_ALLOWED_EFFORT = ['low', 'medium'];
const PROMO_MAX_BODY = 8 * 1024 * 1024;

// USD per million tokens (Sonnet 5.5): input, output, cache read, 5-minute cache write.
const PROMO_PRICE_INPUT = 2.0;
const PROMO_PRICE_OUTPUT = 10.0;
const PROMO_PRICE_CACHE_READ = 0.10;
const PROMO_PRICE_CACHE_WRITE = 2.50;

/** Null when the request may be relayed, else 'bad_request'. */
function promo_validate_request(array $body, string $clientHeader): ?string
{
    if (!str_starts_with($clientHeader, 'ios/')) {
        return 'bad_request';
    }
    foreach (array_keys($body) as $key) {
        if (!in_array($key, PROMO_ALLOWED_KEYS, true)) {
            return 'bad_request';
        }
    }
    if (($body['model'] ?? null) !== PROMO_MODEL) {
        return 'bad_request';
    }
    $maxTokens = $body['max_tokens'] ?? null;
    if (!is_int($maxTokens) || $maxTokens < 1 || $maxTokens > PROMO_MAX_TOKENS) {
        return 'bad_request';
    }
    if (!isset($body['messages']) || !is_array($body['messages']) || $body['messages'] === []) {
        return 'bad_request';
    }
    foreach (['tools', 'thinking', 'output_config'] as $key) {
        if (array_key_exists($key, $body) && !is_array($body[$key])) {
            return 'bad_request';
        }
    }
    if (array_key_exists('fallbacks', $body) && $body['fallbacks'] !== 'default') {
        return 'bad_request'; // anything else could name a pricier model
    }
    foreach ($body['tools'] ?? [] as $tool) {
        // Custom tools only: server tools (web search, code execution) bill per use, outside the budget math.
        if (
            !is_array($tool)
            || !isset($tool['name']) || !is_string($tool['name'])
            || !isset($tool['input_schema']) || !is_array($tool['input_schema'])
            || (array_key_exists('type', $tool) && $tool['type'] !== 'custom')
        ) {
            return 'bad_request';
        }
    }
    if (isset($body['output_config']['effort']) && !in_array($body['output_config']['effort'], PROMO_ALLOWED_EFFORT, true)) {
        return 'bad_request';
    }
    return null;
}

/** Dollar cost of one response's `usage` block; missing counts are 0. */
function promo_cost_usd(array $usage): float
{
    $tokens = fn (string $k): int => isset($usage[$k]) && is_numeric($usage[$k]) ? (int) $usage[$k] : 0;
    return (
        $tokens('input_tokens') * PROMO_PRICE_INPUT
        + $tokens('output_tokens') * PROMO_PRICE_OUTPUT
        + $tokens('cache_read_input_tokens') * PROMO_PRICE_CACHE_READ
        + $tokens('cache_creation_input_tokens') * PROMO_PRICE_CACHE_WRITE
    ) / 1000000;
}

/** Today's state: the stored one if it is well-formed and from $today, else a fresh empty day. */
function promo_roll_day(?array $state, string $today): array
{
    if (
        $state === null
        || ($state['date'] ?? null) !== $today
        || !isset($state['spend']) || !(is_int($state['spend']) || is_float($state['spend']))
        || !isset($state['calls']) || !is_array($state['calls'])
    ) {
        return ['date' => $today, 'spend' => 0.0, 'calls' => []];
    }
    return $state;
}

/** True when reserving $reservation more dollars keeps today's spend within the budget. */
function promo_fits_budget(array $state, float $reservation, float $dailyBudget): bool
{
    return (float) $state['spend'] + $reservation <= $dailyBudget;
}

/** 'promo_paused_today' once the daily budget is spent or $reservation wouldn't fit, else 'rate_limited' for a busy address, else null. */
function promo_limit(array $state, string $addr, float $dailyBudget, int $perAddr, float $reservation = 0.0): ?string
{
    if ((float) $state['spend'] >= $dailyBudget || !promo_fits_budget($state, $reservation, $dailyBudget)) {
        return 'promo_paused_today';
    }
    if ((int) ($state['calls'][$addr] ?? 0) >= $perAddr) {
        return 'rate_limited';
    }
    return null;
}

/** Worst-case dollar cost of one call: every max_token at the output price, plus the body at ~3 bytes per input token. */
function promo_reservation_usd(int $maxTokens, int $bodyBytes): float
{
    return ($maxTokens * PROMO_PRICE_OUTPUT + (int) ceil($bodyBytes / 3) * PROMO_PRICE_INPUT) / 1000000;
}

/** Adds a reservation to today's spend before the call goes out. */
function promo_reserve(array $state, float $usd): array
{
    $state['spend'] = (float) $state['spend'] + $usd;
    return $state;
}

/** Swaps a reservation for the real cost (0 for a refund); spend never goes below 0. */
function promo_settle(array $state, float $reserved, float $actual): array
{
    $state['spend'] = max(0.0, (float) $state['spend'] - $reserved + $actual);
    return $state;
}

/** True for `application/json`, with or without parameters such as `; charset=utf-8`. */
function promo_is_json_content_type(string $header): bool
{
    return strtolower(trim(explode(';', $header, 2)[0])) === 'application/json';
}

function promo_record_call(array $state, string $addr): array
{
    $state['calls'][$addr] = (int) ($state['calls'][$addr] ?? 0) + 1;
    return $state;
}

/** [status, code] to send instead of Anthropic's answer when it means the promo is paused; null to pass it through. */
function promo_upstream_override(int $status, string $body): ?array
{
    if ($status < 400) {
        return null;
    }
    $parsed = json_decode($body, true);
    $text = is_array($parsed) ? ($parsed['error']['message'] ?? '') : $body;
    if (is_string($text) && stripos($text, 'spend limit') !== false) {
        return [429, 'promo_paused_month'];
    }
    if (is_string($text) && stripos($text, 'credit balance') !== false) {
        return [503, 'promo_paused'];
    }
    if ($status === 401 || $status === 403) {
        return [503, 'promo_paused'];
    }
    return null;
}

/** The body re-encoded from one parse (objects kept, so `{}` stays `{}`), or null if it isn't a JSON object. Duplicate keys collapse to the last, the value validation saw. */
function promo_canonical_body(string $raw): ?string
{
    try {
        $obj = json_decode($raw, false, 512, JSON_THROW_ON_ERROR);
        if (!$obj instanceof stdClass) {
            return null;
        }
        return json_encode($obj, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
    } catch (\Throwable) {
        return null;
    }
}

function promo_error(string $code): array
{
    $messages = [
        'bad_request' => 'The request was not accepted.',
        'rate_limited' => 'Too many free requests from this device today.',
        'promo_paused_today' => 'Free Claude is used up for today.',
        'promo_paused_month' => 'Free Claude is paused for this month.',
        'promo_paused' => 'Free Claude is paused.',
    ];
    return ['error' => ['type' => $code, 'message' => $messages[$code] ?? 'Free Claude is unavailable.']];
}

if (defined('PROMO_HELPERS_ONLY')) {
    return;
}

// ---- Routing (skipped when the file is included for the helper checks) ----

const PROMO_UPSTREAM_URL = 'https://api.anthropic.com/v1/messages';
const PROMO_BASE_DIR = __DIR__ . '/../..'; // public_html/api -> the account home, outside the web root

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function promo_respond(int $status, string $body): never
{
    http_response_code($status);
    echo $body;
    exit;
}

function promo_fail(int $status, string $code): never
{
    promo_respond($status, json_encode(promo_error($code)));
}

/** Opens and exclusively locks the usage file; null when it can't be used. */
function promo_open_data()
{
    $dir = PROMO_BASE_DIR . '/promo-data';
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return null;
    }
    $handle = @fopen($dir . '/usage.json', 'c+');
    if ($handle === false) {
        return null;
    }
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        return null;
    }
    return $handle;
}

function promo_read_state($handle, string $today): array
{
    $stored = json_decode((string) stream_get_contents($handle), true);
    return promo_roll_day(is_array($stored) ? $stored : null, $today);
}

/** Writes the state back, then unlocks and closes; false when the write didn't land. */
function promo_write_close($handle, array $state): bool
{
    $json = (string) json_encode($state);
    $ok = ftruncate($handle, 0) && rewind($handle) && fwrite($handle, $json) === strlen($json) && fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return $ok;
}

/** Swaps the reservation for the real cost under the lock; logs one line (no personal data) if it can't. */
function promo_settle_spend(float $reserved, float $actual): void
{
    $handle = promo_open_data();
    if ($handle === null || !promo_write_close($handle, promo_settle(promo_read_state($handle, gmdate('Y-m-d')), $reserved, $actual))) {
        error_log('noplan promo: could not settle spend (reserved ' . $reserved . ', actual ' . $actual . ')');
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    promo_fail(405, 'method_not_allowed');
}
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > PROMO_MAX_BODY) {
    promo_fail(413, 'bad_request');
}
if (!promo_is_json_content_type((string) ($_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? ''))) {
    promo_fail(400, 'bad_request');
}

$configFile = PROMO_BASE_DIR . '/promo-config.php';
try {
    $config = is_file($configFile) ? @include $configFile : null;
} catch (\Throwable) {
    $config = null; // a ParseError in the config must fail closed, not 500
}
if (
    !is_array($config)
    || ($config['enabled'] ?? false) !== true
    || !is_string($config['api_key'] ?? null) || $config['api_key'] === ''
    || !is_string($config['salt'] ?? null) || strlen($config['salt']) < 32
    || !is_numeric($config['daily_budget_usd'] ?? null)
    || !is_int($config['per_address_daily_calls'] ?? null)
) {
    promo_fail(503, 'promo_paused');
}

$raw = (string) file_get_contents('php://input', false, null, 0, PROMO_MAX_BODY + 1);
if (strlen($raw) > PROMO_MAX_BODY) {
    promo_fail(413, 'bad_request');
}
$body = json_decode($raw, true);
$canonical = promo_canonical_body($raw);
if (
    !is_array($body) || $canonical === null
    || promo_validate_request($body, (string) ($_SERVER['HTTP_X_NOPLAN_CLIENT'] ?? '')) !== null
) {
    promo_fail(400, 'bad_request');
}

// Behind the CDN the last X-Forwarded-For entry is the one our own edge appended.
$forwarded = array_map('trim', explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? '')));
$ip = end($forwarded) ?: (string) ($_SERVER['REMOTE_ADDR'] ?? '');
$addr = hash('sha256', $config['salt'] . $ip);
$today = gmdate('Y-m-d');

$handle = promo_open_data();
if ($handle === null) {
    promo_fail(503, 'promo_paused');
}
$state = promo_read_state($handle, $today);
$reserved = promo_reservation_usd($body['max_tokens'], strlen($canonical));
$limit = promo_limit($state, $addr, (float) $config['daily_budget_usd'], $config['per_address_daily_calls'], $reserved);
if ($limit !== null) {
    promo_write_close($handle, $state);
    promo_fail(429, $limit);
}
if (!promo_write_close($handle, promo_reserve(promo_record_call($state, $addr), $reserved))) {
    promo_fail(503, 'promo_paused'); // an unrecorded reservation could overspend: fail closed
}

set_time_limit(200);
$curl = curl_init(PROMO_UPSTREAM_URL);
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $canonical,
    CURLOPT_HTTPHEADER => [
        'x-api-key: ' . $config['api_key'],
        'anthropic-version: 2023-06-01',
        'anthropic-beta: server-side-fallback-2026-07-01',
        'content-type: application/json',
    ],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 180,
]);
$upstreamBody = curl_exec($curl);
$upstreamStatus = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
if (!is_string($upstreamBody) || $upstreamStatus === 0) {
    promo_fail(502, 'upstream_unreachable'); // keeps the reservation: Anthropic may have billed it
}

if ($upstreamStatus >= 200 && $upstreamStatus < 300) {
    $parsed = json_decode($upstreamBody, true);
    $usage = is_array($parsed) && is_array($parsed['usage'] ?? null) ? $parsed['usage'] : [];
    $model = is_array($parsed) && is_string($parsed['model'] ?? null) ? $parsed['model'] : '';
    if ($model !== PROMO_MODEL) {
        error_log('noplan promo: priced at ' . PROMO_MODEL . ' rates but answered by model ' . substr(preg_replace('/[^A-Za-z0-9._:-]/', '', $model), 0, 64));
    }
    promo_settle_spend($reserved, promo_cost_usd($usage));
} elseif ($upstreamStatus >= 400 && $upstreamStatus < 500) {
    promo_settle_spend($reserved, 0.0); // Anthropic doesn't bill 4xx: refund
} // 5xx and anything else keeps the reservation

$override = promo_upstream_override($upstreamStatus, $upstreamBody);
if ($override !== null) {
    promo_fail($override[0], $override[1]);
}
promo_respond($upstreamStatus, $upstreamBody);
