# 문서 디자인 (제안서·견적서 공통)

손님에게 보내는 문서가 한 회사 것처럼 보이게 하는 공통 모양. 파일은 `doc.css` 하나이고 클래스는 모두 `nd-` 로 시작한다.

## 정한 것

| 무엇 | 값 |
|---|---|
| 바탕색 | 남색 `#0A1F3D` (표지, 머리띠, 큰 숫자 칸) |
| 포인트 | 금색 `#B89968`, 남색 위 글씨는 밝은 금색 `#D9BE8E` |
| 종이 | 흰색, 안내 칸은 크림색 `#F5F2EA` |
| 글씨 | 본문 `#33445C`, 제목과 굵은 글씨 `#0A1F3D`, 보조 `#6B7A90` |
| 글꼴 | Pretendard Variable (work 가 쓰는 주소 그대로) |
| 종이 크기 | A4 = 794×1123px, 좌우 여백 64px |
| 그림 | 오른쪽 아래 모서리에서 퍼지는 금색 호 (카드 댈 때 신호) |

## 이미 맞는 것 (2026-12-24)

견적서(`quote/pdf.js`, `q/view.css`)도 같은 5월 제안서에서 색을 가져와 남색, 금색, 크림색, 선 색이 이 값과 같다. 지금 그대로도 한 회사 문서로 보인다. 더 맞추고 싶으면 머리의 금색 줄 대신 오른쪽 모서리의 금색 호를 넣는다.

## 새 문서에서 쓰는 법

```html
<link rel="stylesheet" href="/doc-design/doc.css">
<div class="nd">                         <!-- 문서 전체를 감싼다 -->
  <div class="nd-page">                  <!-- A4 한 장 -->
    <header class="nd-band">…</header>   <!-- 첫 장 머리띠: .nd-co 회사, h1 제목, .nd-for 받는 분, dl.nd-meta 날짜·유효기간·담당 -->
    <div class="nd-body">…</div>
    <div class="nd-ask">…</div>          <!-- 맨 아래 담당자와 전화번호 -->
    <div class="nd-foot"><span></span><span></span></div>
  </div>
</div>
```

- 머리띠의 금색 호는 `proposal/render.js` 의 `WAVE` 를 그대로 쓴다.
- 합계처럼 꼭 봐야 하는 숫자는 `dl.nd-figs` (첫 칸이 금색 큰 숫자), 조건은 `dl.nd-rows`, 품목은 `table.nd-tb` (오른쪽 맞춤 `.r`).
- 품목 사진은 `<td>` 안에 폭 72px 정도로 넣고 배경은 흰색.
- 휴대폰에서 바로 읽는 화면은 바깥을 `<article class="nd nd-flow">` 로 바꾸면 같은 조각이 폭에 맞춰 흐른다.
- PDF·사진·보내기는 `proposal/send.js` (`toPdf`, `share`, `smsHref`, `canShareFiles`).
- 그림은 `<svg>` 를 직접 넣지 말고 `<img>` 로 넣는다. 그대로 두면 PDF 에서 빠진다.
