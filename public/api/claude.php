<?php
declare(strict_types=1);

// noplan free-Claude promo relay: the iOS app POSTs an Anthropic Messages API body; this file
// checks it and forwards it with the owner's key (routing and forwarding are added separately).
// Stores nothing about people or prompts. Persisted state is one small JSON file in the system
// temp dir holding today's date, today's dollar spend and per-address call counts, where the
// address is a salted hash, never the raw IP. It resets when the date changes.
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

/** 'promo_paused_today' once the daily budget is spent, else 'rate_limited' for a busy address, else null. */
function promo_limit(array $state, string $addr, float $dailyBudget, int $perAddr): ?string
{
    if ((float) $state['spend'] >= $dailyBudget) {
        return 'promo_paused_today';
    }
    if ((int) ($state['calls'][$addr] ?? 0) >= $perAddr) {
        return 'rate_limited';
    }
    return null;
}

function promo_record_call(array $state, string $addr): array
{
    $state['calls'][$addr] = (int) ($state['calls'][$addr] ?? 0) + 1;
    return $state;
}

function promo_record_cost(array $state, float $usd): array
{
    $state['spend'] = (float) $state['spend'] + $usd;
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
    if ($status === 401 || $status === 403) {
        return [503, 'promo_paused'];
    }
    return null;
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
