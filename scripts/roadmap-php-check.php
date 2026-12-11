<?php
declare(strict_types=1);

// Runs public/api/roadmap.php's helpers against the shared fixtures. No PHP on the dev Mac,
// so run it with `pnpm check:php` (WebAssembly PHP through npx). Exit code 1 on any mismatch.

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

exit($failed > 0 ? 1 : 0);
