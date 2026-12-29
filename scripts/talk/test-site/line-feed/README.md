# LINE 글을 테스트 메신저에 넣는 일꾼

- `worker.js`: Cloudflare Worker `work-talk-test-line-feed`. **푸시로 배포되지 않는다** (GitHub 의 배포 열쇠에 Worker 권한이 없음). 고치면 Cloudflare 에서 직접 올린다.
- `api.js`: 테스트 사이트의 `/api/line-feed`. talk-test 브랜치에 푸시하면 사이트와 함께 배포된다.

| 바인딩 | 값 |
| --- | --- |
| `LINE_KV` | 운영 KV. `line_raw_queue` 를 읽기만 한다 |
| `FEEDER` | Durable Object `LineFeed` (SQLite) |
| `FEED` | `on`. 다른 값이면 다음에 깨어날 때 멈춘다 |
| `FEED_FROM` | 이 시각 뒤에 온 글부터 넣는다 |
| `TARGET` | `https://work-talk-test.pages.dev/api/line-feed` |
| `FEED_KEY` | 비밀값. 테스트 DB `talk_state` 의 `line_key` 에 `SHA-256("line:" + 열쇠)` 를 넣는다 |

- LINE 방 이름은 테스트 DB `talk_state` 의 `line_rooms` (`{ 방 번호: 이름 }`).
- 바로 끄기: `talk_state` 의 `line_key` 줄을 지운다. 완전히 없애기: Worker 를 지운다.
- 처음 배포한 뒤에는 Worker 를 한 번 불러야 알람이 걸린다.
