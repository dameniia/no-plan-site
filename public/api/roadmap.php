<?php
declare(strict_types=1);

// noplan roadmap API: the live list behind /next, /roadmap and the home summary.
//
// GET                    -> { ok, items|null, version, editor }   (public; items null + version "none"
//                           until the first save creates the file)
// POST ?action=login     { password }            -> { ok } + np_editor cookie
// POST ?action=logout                            -> { ok }, cookie cleared
// POST ?action=save      { items, baseVersion }  -> { ok, version }   (editor cookie required)
//
// Data and config live one level above public_html (domains/no-plan.app/), out of reach of
// the web and of the FTP deploy. The config is made with `pnpm roadmap:hash` and never committed.
// validate_roadmap() mirrors validateRoadmap() in src/lib/roadmap.js: change both together.
// scripts/roadmap-dev-store.js speaks the same protocol under `pnpm dev`.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const BASE_DIR = __DIR__ . '/../..';
const DATA_DIR = BASE_DIR . '/roadmap-data';
const DATA_FILE = DATA_DIR . '/roadmap.json';
const CONFIG_FILE = BASE_DIR . '/roadmap-config.php';
const ALLOWED_HOSTS = ['no-plan.app', 'www.no-plan.app'];
const COOKIE = 'np_editor';
const SESSION_SECONDS = 30 * 24 * 3600;
const MAX_BODY = 1000000;
const NO_FILE_VERSION = 'none';
const STATUSES = ['backlog', 'planned', 'in-dev', 'in-test', 'ready', 'released'];
const TITLE_MAX = 120;
const NOTE_MAX = 500;
// Failed logins per window, counted twice: per visitor (last X-Forwarded-For entry, added by
// the CDN) and per connecting address (REMOTE_ADDR), which can't be made up by someone who
// sends requests straight to the origin IP and writes their own X-Forwarded-For. The address
// limit is higher because CDN edges are shared. No global cap: anyone could fill it and lock
// the owner out; PBKDF2 and a 12+ character password carry that load.
const LOGIN_VISITOR_LIMIT = 5;
const LOGIN_ADDRESS_LIMIT = 20;
const LOGIN_VISITOR_WINDOW = 900;  // 15 min

function respond(int $status, array $body): never
{
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(int $status, string $code, array $extra = []): never
{
    respond($status, ['ok' => false, 'error' => $code] + $extra);
}

/** The config array, or null when roadmap-config.php is missing or malformed. */
function load_config(): ?array
{
    static $config = false;
    if ($config === false) {
        $loaded = is_file(CONFIG_FILE) ? (include CONFIG_FILE) : null;
        $config = is_array($loaded)
            && is_string($loaded['password_hash'] ?? null)
            && is_string($loaded['session_key'] ?? null)
            && strlen($loaded['session_key']) >= 32
            ? $loaded : null;
    }
    return $config;
}

function require_config(): array
{
    $config = load_config();
    if ($config === null) {
        fail(503, 'not_configured');
    }
    return $config;
}

function sign(string $expiry, string $key): string
{
    return hash_hmac('sha256', $expiry, $key);
}

function is_editor(): bool
{
    $config = load_config();
    $cookie = (string) ($_COOKIE[COOKIE] ?? '');
    if ($config === null || !preg_match('/^(\d{1,12})\.([0-9a-f]{64})$/', $cookie, $m)) {
        return false;
    }
    return (int) $m[1] > time() && hash_equals(sign($m[1], $config['session_key']), $m[2]);
}

function set_editor_cookie(string $value, int $expires): void
{
    setcookie(COOKIE, $value, [
        'expires' => $expires,
        'path' => '/api/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

/** pbkdf2$sha256$<iterations>$<salt hex>$<key hex>, as made by scripts/roadmap-hash.js. */
function password_matches(string $password, string $stored): bool
{
    $parts = explode('$', $stored);
    if (count($parts) !== 5 || $parts[0] !== 'pbkdf2' || $parts[1] !== 'sha256' || !ctype_digit($parts[2])) {
        return false;
    }
    $salt = @hex2bin($parts[3]);
    if ($salt === false || strlen($parts[4]) !== 64) {
        return false;
    }
    return hash_equals($parts[4], hash_pbkdf2('sha256', $password, $salt, (int) $parts[2], 64));
}

/** Runs $fn on the recent attempt timestamps for $key under an exclusive lock and saves what it returns. */
function with_attempts(string $key, int $window, callable $fn): mixed
{
    $dir = sys_get_temp_dir() . '/noplan-roadmap-login';
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return null;
    }
    $handle = @fopen($dir . '/' . hash('sha256', $key) . '.json', 'c+');
    if ($handle === false) {
        return null;
    }
    flock($handle, LOCK_EX);
    $now = time();
    $stamps = json_decode((string) stream_get_contents($handle), true);
    $stamps = is_array($stamps) ? array_values(array_filter($stamps, fn ($t) => is_int($t) && $t > $now - $window)) : [];
    [$stamps, $result] = $fn($stamps, $now);
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($stamps));
    flock($handle, LOCK_UN);
    fclose($handle);
    return $result;
}

/**
 * Counts a login attempt for $key before the password is checked, so parallel requests can't all
 * read a count below the limit. False (nothing recorded) when $key used its $limit in the window.
 */
function begin_attempt(string $key, int $limit, int $window): bool
{
    $allowed = with_attempts($key, $window, function (array $stamps, int $now) use ($limit): array {
        if (count($stamps) >= $limit) {
            return [$stamps, false];
        }
        $stamps[] = $now;
        return [$stamps, true];
    });
    return $allowed !== false; // null: can't rate limit here; don't block the owner
}

/** Gives back the attempt begin_attempt() recorded, after a correct password. */
function forget_attempt(string $key): void
{
    with_attempts($key, LOGIN_VISITOR_WINDOW, function (array $stamps): array {
        array_pop($stamps);
        return [$stamps, null];
    });
}

/**
 * The CDN sits in front of this host, so REMOTE_ADDR can be a shared edge address. The CDN
 * appends the address it saw to X-Forwarded-For; earlier entries come from the client and
 * can be made up, so use the last one.
 */
function visitor_from(string $forwardedFor, string $remoteAddr): string
{
    $entries = array_values(array_filter(array_map('trim', explode(',', $forwardedFor)), fn ($e) => $e !== ''));
    return $entries !== [] ? $entries[count($entries) - 1] : $remoteAddr;
}

/** Same rules and wording as validateRoadmap() in src/lib/roadmap.js. */
function validate_roadmap(mixed $items): array
{
    if (!is_array($items) || !array_is_list($items)) {
        return ['items must be an array'];
    }
    $errors = [];
    $seen = [];
    foreach ($items as $item) {
        $id = is_array($item) ? ($item['id'] ?? null) : null;
        if (!is_string($id) || $id === '') {
            $errors[] = 'An item has no id';
            continue;
        }
        if (isset($seen[$id])) {
            $errors[] = "$id: duplicate id";
        }
        $seen[$id] = true;
        $status = $item['status'] ?? null;
        if (!in_array($status, STATUSES, true)) {
            $errors[] = "$id: unknown status \"" . (is_scalar($status) ? $status : '') . '"';
        }
        $title = is_string($item['title'] ?? null) ? trim($item['title']) : '';
        if ($title === '') {
            $errors[] = "$id: title is empty";
        } elseif (mb_strlen($title) > TITLE_MAX) {
            $errors[] = "$id: title is longer than " . TITLE_MAX . ' characters';
        }
        $note = $item['note'] ?? null;
        if ($note !== null && (!is_string($note) || mb_strlen($note) > NOTE_MAX)) {
            $errors[] = "$id: note must be at most " . NOTE_MAX . ' characters';
        }
        $build = $item['build'] ?? null;
        $hasBuild = $build !== null && $build !== '' && $build !== false && $build !== 0;
        if ($status === 'released' && !$hasBuild) {
            $errors[] = "$id: released item has no build";
        }
        if ($status !== 'released' && $hasBuild) {
            $errors[] = "$id: only released items can have a build";
        }
        if ($hasBuild && (!is_scalar($build) || !preg_match('/^\d+(\.\d+){0,2}$/', (string) $build))) {
            $errors[] = "$id: build \"" . (is_scalar($build) ? $build : '') . '" must look like 1.2 or 1.2.3';
        }
        $updated = $item['updated'] ?? null;
        if (!is_string($updated) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $updated)) {
            $errors[] = "$id: updated \"" . (is_scalar($updated) ? $updated : '') . '" must be a YYYY-MM-DD date';
        }
    }
    return $errors;
}

function read_body(): array
{
    $raw = (string) file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if (strlen($raw) > MAX_BODY) {
        fail(413, 'too_large');
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fail(400, 'invalid_request');
    }
    return $data;
}

// --- Routing -----------------------------------------------------------------------------

// scripts/roadmap-php-check.php defines this to load the helpers without routing.
if (defined('ROADMAP_HELPERS_ONLY')) {
    return;
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
$action = (string) ($_GET['action'] ?? '');

if ($method === 'GET' && $action === '') {
    $items = null;
    $version = NO_FILE_VERSION;
    $handle = @fopen(DATA_FILE, 'r');
    if ($handle !== false) {
        flock($handle, LOCK_SH);
        $bytes = (string) stream_get_contents($handle);
        flock($handle, LOCK_UN);
        fclose($handle);
        if ($bytes !== '') {
            $decoded = json_decode($bytes, true);
            if (!is_array($decoded) || !is_array($decoded['items'] ?? null)) {
                error_log('noplan roadmap: data file is not valid JSON');
                fail(500, 'read_failed');
            }
            $items = $decoded['items'];
            $version = sha1($bytes);
        }
    }
    respond(200, ['ok' => true, 'items' => $items, 'version' => $version, 'editor' => is_editor()]);
}

if ($method !== 'POST' || !in_array($action, ['login', 'logout', 'save'], true)) {
    header('Allow: GET, POST');
    fail(405, 'method_not_allowed');
}

// Browsers send Origin on cross-site POSTs; reject anything not from this site.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && !in_array(parse_url($origin, PHP_URL_HOST), ALLOWED_HOSTS, true)) {
    fail(403, 'forbidden');
}

if ($action === 'logout') {
    set_editor_cookie('', 1);
    respond(200, ['ok' => true]);
}

if ($action === 'login') {
    $config = require_config();
    $remote = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    $addressKey = 'a:' . $remote;
    $visitorKey = 'v:' . visitor_from((string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''), $remote);
    if (!begin_attempt($addressKey, LOGIN_ADDRESS_LIMIT, LOGIN_VISITOR_WINDOW)) {
        fail(429, 'rate_limited');
    }
    if (!begin_attempt($visitorKey, LOGIN_VISITOR_LIMIT, LOGIN_VISITOR_WINDOW)) {
        forget_attempt($addressKey);
        fail(429, 'rate_limited');
    }
    $password = (string) (read_body()['password'] ?? '');
    if ($password === '' || !password_matches($password, $config['password_hash'])) {
        fail(401, 'bad_password');
    }
    forget_attempt($visitorKey);
    forget_attempt($addressKey);
    $expires = time() + SESSION_SECONDS;
    set_editor_cookie($expires . '.' . sign((string) $expires, $config['session_key']), $expires);
    respond(200, ['ok' => true]);
}

// $action === 'save'
require_config();
if (!is_editor()) {
    fail(401, 'unauthorized');
}
$body = read_body();
$baseVersion = $body['baseVersion'] ?? null;
if (!is_string($baseVersion) || $baseVersion === '') {
    fail(400, 'invalid_request');
}
$details = validate_roadmap($body['items'] ?? null);
if ($details !== []) {
    fail(422, 'invalid_roadmap', ['details' => $details]);
}

if (!is_dir(DATA_DIR) && !@mkdir(DATA_DIR, 0700, true) && !is_dir(DATA_DIR)) {
    error_log('noplan roadmap: cannot create ' . DATA_DIR);
    fail(500, 'write_failed');
}
// A separate lock file, so the data file itself can be replaced atomically with rename().
$lock = @fopen(DATA_DIR . '/.lock', 'c');
if ($lock === false || !flock($lock, LOCK_EX)) {
    fail(500, 'write_failed');
}
$current = is_file(DATA_FILE) ? (string) file_get_contents(DATA_FILE) : '';
$currentVersion = $current === '' ? NO_FILE_VERSION : sha1($current);
if (!hash_equals($currentVersion, $baseVersion)) {
    fail(409, 'conflict');
}
$text = json_encode(['items' => $body['items']], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
$tmp = DATA_FILE . '.tmp';
if (@file_put_contents($tmp, $text) === false || !@rename($tmp, DATA_FILE)) {
    error_log('noplan roadmap: write failed');
    fail(500, 'write_failed');
}
flock($lock, LOCK_UN);
fclose($lock);
respond(200, ['ok' => true, 'version' => sha1($text)]);
