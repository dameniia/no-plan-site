<?php
declare(strict_types=1);

// Runs public/api/claude.php's helpers against the shared fixtures. No PHP on the dev Mac,
// so run it with `pnpm check:php` (WebAssembly PHP through pnpm dlx). Exit code 1 on any mismatch.

define('PROMO_HELPERS_ONLY', true);
require __DIR__ . '/../public/api/claude.php';

$failed = 0;
$check = function (string $name, bool $ok, string $detail = '') use (&$failed): void {
    echo ($ok ? 'ok   ' : 'FAIL ') . $name . ($ok || $detail === '' ? '' : "\n     $detail") . "\n";
    if (!$ok) {
        $failed++;
    }
};
$near = fn (float $a, float $b): bool => abs($a - $b) < 1e-9;

$cases = json_decode((string) file_get_contents(__DIR__ . '/../src/lib/fixtures/promo-validation.json'), true);
foreach ($cases as $c) {
    $got = promo_validate_request($c['body'], $c['client']);
    $check('promo_validate_request: ' . $c['name'], $got === $c['expected'], var_export($got, true));
}

$check('cost: 1M in + 100k out = 3.0', $near(promo_cost_usd(['input_tokens' => 1000000, 'output_tokens' => 100000]), 3.0));
$check('cost: 1M cache read + 1M cache write = 2.6', $near(promo_cost_usd(['cache_read_input_tokens' => 1000000, 'cache_creation_input_tokens' => 1000000]), 2.6));
$check('cost: missing usage = 0', promo_cost_usd([]) === 0.0);

$empty = ['date' => '2026-12-15', 'spend' => 0.0, 'calls' => []];
$check('roll_day: null state is empty', promo_roll_day(null, '2026-12-15') === $empty);
$check('roll_day: malformed state is empty', promo_roll_day(['junk' => 1], '2026-12-15') === $empty);
$old = ['date' => '2026-12-14', 'spend' => 2.5, 'calls' => ['a' => 3]];
$check('roll_day: yesterday rolls', promo_roll_day($old, '2026-12-15') === $empty);
$same = ['date' => '2026-12-15', 'spend' => 1.25, 'calls' => ['a' => 3]];
$check('roll_day: same day is kept', promo_roll_day($same, '2026-12-15') === $same);

$st = fn (float $spend, int $calls): array => ['date' => '2026-12-15', 'spend' => $spend, 'calls' => ['a' => $calls]];
$check('limit: budget reached pauses', promo_limit($st(3.30, 0), 'a', 3.30, 150) === 'promo_paused_today');
$check('limit: call cap rate limits', promo_limit($st(0.0, 150), 'a', 3.30, 150) === 'rate_limited');
$check('limit: just under both is null', promo_limit($st(3.29, 149), 'a', 3.30, 150) === null);
$check('limit: budget wins when both hit', promo_limit($st(3.30, 150), 'a', 3.30, 150) === 'promo_paused_today');
$check('limit: another address is unaffected', promo_limit($st(0.0, 150), 'b', 3.30, 150) === null);

$s = promo_record_call(promo_record_call($empty, 'a'), 'a');
$check('record_call counts per address', $s['calls'] === ['a' => 2] && $s['spend'] === 0.0);
$s = promo_record_cost(promo_record_cost($empty, 0.5), 0.25);
$check('record_cost adds spend', $near($s['spend'], 0.75) && $s['calls'] === []);

$spendBody = '{"error":{"type":"invalid_request_error","message":"Your workspace has reached its monthly Spend Limit"}}';
$check('override: spend limit message', promo_upstream_override(400, $spendBody) === [429, 'promo_paused_month']);
$check('override: 200 mentioning spend limit passes through', promo_upstream_override(200, $spendBody) === null);
$check('override: spend limit in raw non-JSON body', promo_upstream_override(400, 'Spend Limit reached') === [429, 'promo_paused_month']);
$check('override: spend limit outside error.message ignored', promo_upstream_override(400, '{"error":{"type":"invalid_request_error","message":"bad"},"note":"spend limit"}') === null);
$check('override: 401 pauses', promo_upstream_override(401, '{}') === [503, 'promo_paused']);
$check('override: 403 pauses', promo_upstream_override(403, '{}') === [503, 'promo_paused']);
$check('override: 529 passes through', promo_upstream_override(529, '{"error":{"type":"overloaded_error","message":"Overloaded"}}') === null);

$dup = promo_canonical_body('{"model":"claude-opus","model":"claude-sonnet-5-5","max_tokens":5}');
$check('canonical: duplicate model keys collapse to the validated value', $dup !== null && substr_count($dup, '"model"') === 1 && str_contains($dup, '"model":"claude-sonnet-5-5"'), (string) $dup);
$check('canonical: empty object survives', str_contains((string) promo_canonical_body('{"a":{"properties":{}}}'), '"properties":{}'));
$b64 = 'AAAA+/==/9j/4AAQ';
$check('canonical: base64 and slashes round-trip', str_contains((string) promo_canonical_body('{"data":"' . str_replace('/', '\\/', $b64) . '"}'), '"data":"' . $b64 . '"'));
$check('canonical: float zero preserved', str_contains((string) promo_canonical_body('{"t":1.0}'), '"t":1.0'));
$check('canonical: non-object is null', promo_canonical_body('[1]') === null && promo_canonical_body('nope') === null);

$e = promo_error('rate_limited');
$check('error shape', $e['error']['type'] === 'rate_limited' && is_string($e['error']['message']) && $e['error']['message'] !== '');

exit($failed > 0 ? 1 : 0);
