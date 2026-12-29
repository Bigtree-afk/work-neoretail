/**
 * 메신저 테스트 사이트 만들기 — node scripts/talk/test-site/build.mjs <나갈 폴더>
 * 메신저에 필요한 파일만 골라 담고, 화면에 "테스트"를 표시하고, 여러 번 쓰는 접속 번호를 켠다.
 * 운영 코드는 바꾸지 않는다. 고칠 자리를 못 찾으면 멈춘다.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('나갈 폴더를 적어 주세요');
const FILES = ['talk', 'ok', 'quote', 'q', 'functions/api/quotes.js', 'functions/api/quote-view.js',  'auth-guard.js', 'functions/_shared', 'functions/api/_middleware.js', 'functions/api/auth.js', 'functions/api/auth',
  'functions/api/talk.js', 'functions/api/talk', 'functions/api/stores.js', 'functions/api/file.js', 'functions/api/products.js', 'functions/api/install-ok.js', 'functions/api/whitelist.js'];
for (const f of FILES) { mkdirSync(dirname(join(out, f)), { recursive: true }); cpSync(f, join(out, f), { recursive: true }); }
cpSync('scripts/talk/test-site/line-feed/api.js', join(out, 'functions/api/line-feed.js'));   // LINE 글 받는 주소 (운영에는 없다)
cpSync('scripts/talk/test-site/wrangler.toml', join(out, 'wrangler.toml'));

function edit(file, ...pairs) {
  let s = readFileSync(join(out, file), 'utf8');
  for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(file + ' 에서 고칠 자리를 못 찾음: ' + a); s = s.replaceAll(a, b); }
  writeFileSync(join(out, file), s);
}
edit('talk/index.html', ['업무 메신저', '메신저 테스트'], ['#1E3A5F', '#9A3412'], ['또는 연결 번호로 로그인', '접속 번호로 로그인'],
  ['이미 로그인된 PC에서 메신저 테스트의 설정, 휴대폰 연결을 열면 번호를 만들 수 있어요.', '받은 테스트 접속 번호를 적어 주세요. 여기서 하는 일은 실제 업무에 반영되지 않아요.']);
edit('talk/manifest.webmanifest', ['업무 메신저', '메신저 테스트'], ['#1E3A5F', '#9A3412']);
edit('talk/app.js', ['업무 메신저', '메신저 테스트'], ['회사에 등록된 구글 계정으로 로그인해 주세요.', '연습용 메신저예요.']);
edit('talk/talk.css', ['--navy:#1E3A5F', '--navy:#9A3412']);
edit('ok/index.html', ['<title>장비 설치 확인', '<title>[테스트] 장비 설치 확인'], ['content="장비 설치 확인"', 'content="[테스트] 장비 설치 확인"']);
// 접속 번호: KV test_codes = { SHA-256: 가짜 직원 메일 }. 번호는 저장소에 적지 않는다
edit('functions/api/auth/pair.js', ['const email = ((r.results || [])[0] || {}).email;',
  "const fixed = JSON.parse((await env.STORES_KV.get('test_codes')) || '{}');\n  const email = ((r.results || [])[0] || {}).email || fixed[await sha('pair:' + code)];"]);
// 상품 들여오기는 관리자만 된다. 테스트 사이트에서는 관리자의 가짜 메일(user1)이 그 자리를 맡는다
edit('functions/api/products.js', ["ADMIN_EMAILS.includes(String(email || '').toLowerCase())", "email === 'user1@test.invalid'"]);
// 견적서: 예시 회사와 양식은 테스트 DB 에만 있다. 고객 링크도 여기서는 로그인한 사람만 연다
edit('functions/api/quotes.js', ["ADMIN_EMAILS.includes(String(email || '').toLowerCase())", "email === 'user1@test.invalid'"]);
edit('functions/api/line-feed.js', ['../../../../functions/_shared/', '../_shared/']);
edit('functions/api/_middleware.js', ["  'quote-view', ", "  'line-feed', // 'quote-view', "]);
edit('talk/quote/index.html', ['견적서 · 업무 메신저', '견적서 · 메신저 테스트'], ['#1E3A5F', '#9A3412'], ['<b>견적서</b>', '<b>견적서 (테스트)</b>']);
edit('q/index.html', ['<main id="quoteView"', '<p style="margin:0;padding:10px 16px;background:#9A3412;color:#fff;font:600 14px sans-serif">테스트 견적서예요. 실제 견적이 아니에요.</p><main id="quoteView"']);
writeFileSync(join(out, 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=/talk/"><title>메신저 테스트</title>');
writeFileSync(join(out, '_headers'), '/*\n  X-Robots-Tag: noindex\n  Cache-Control: no-cache, must-revalidate\n');
