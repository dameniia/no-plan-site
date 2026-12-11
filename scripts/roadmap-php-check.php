<?php
declare(strict_types=1);

// Runs public/api/roadmap.php's helpers against the shared fixtures. No PHP on the dev Mac,
// so run it with `pnpm check:php` (WebAssembly PHP through pnpm dlx). Exit code 1 on any mismatch.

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

$hash = 'sha256$2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b';
$check('password_matches accepts the right password', password_matches('secret', $hash));
$check('password_matches rejects a wrong password', !password_matches('Secret', $hash));
$check('password_matches rejects a malformed hash', !password_matches('secret', 'garbage'));
$check('password_matches rejects an empty password', !password_matches('', 'sha256$' . hash('sha256', '')));

$key = str_repeat('k', 64);
$check('sign is HMAC-SHA256 hex', sign('123', $key) === hash_hmac('sha256', '123', $key));

$check('no failed-login limit is left', !function_exists('begin_attempt') && !function_exists('visitor_from'));

exit($failed > 0 ? 1 : 0);
