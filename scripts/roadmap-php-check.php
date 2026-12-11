<?php
declare(strict_types=1);

// Runs public/api/roadmap.php's helpers against the shared fixtures. No PHP on the dev Mac,
// so run it with `pnpm check:php` (WebAssembly PHP through npx). Exit code 1 on any mismatch.

define('ROADMAP_HELPERS_ONLY', true);
require __DIR__ . '/../public/api/roadmap.php';

$failed = 0;
$check = function (string $name, bool $ok, string $detail = '') use (&$failed): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "\n     $detail") . "\n";
    if (!$ok) {
        $failed++;
    }
};

$cases = json_decode((string) file_get_contents(__DIR__ . '/../src/lib/fixtures/roadmap-validation.json'), true);
foreach ($cases as $c) {
    $got = validate_roadmap($c['items']);
    $check('validate_roadmap: ' . $c['name'], $got === $c['errors'], json_encode($got, JSON_UNESCAPED_UNICODE));
}

$hash = 'pbkdf2$sha256$1000$' . str_repeat('01', 16) . '$b3b47371a14cd2002d72420cd9619439a7a66861360664c4b423b9e079581f53';
$check('password_matches accepts the right password', password_matches('secret', $hash));
$check('password_matches rejects a wrong password', !password_matches('Secret', $hash));
$check('password_matches rejects a malformed hash', !password_matches('secret', 'garbage'));

$key = str_repeat('k', 64);
$check('sign is HMAC-SHA256 hex', sign('123', $key) === hash_hmac('sha256', '123', $key));

// The CDN appends the address it saw; earlier entries come from the client and can be made up.
$check('visitor_from uses the last X-Forwarded-For entry', visitor_from('6.6.6.6, 1.2.3.4', '10.0.0.1') === '1.2.3.4');
$check('visitor_from trims and skips empty entries', visitor_from(' 1.2.3.4 , ', '10.0.0.1') === '1.2.3.4');
$check('visitor_from falls back to REMOTE_ADDR', visitor_from('', '10.0.0.1') === '10.0.0.1');

// Attempts are counted under one lock before the password check, so parallel requests can't
// all read a count below the limit; a correct password gives its attempt back.
$key = 'check:' . bin2hex(random_bytes(8));
$allowed = 0;
for ($i = 0; $i < 7; $i++) {
    $allowed += begin_attempt($key, 5, 900) ? 1 : 0;
}
$check('begin_attempt allows 5 attempts in the window, then refuses', $allowed === 5);
forget_attempt($key);
$check('forget_attempt gives one attempt back', begin_attempt($key, 5, 900) && !begin_attempt($key, 5, 900));
$check('attempt keys are independent', begin_attempt($key . 'x', 5, 900));

exit($failed > 0 ? 1 : 0);
