/**
 * LINE 글을 테스트 메신저로 나르는 일꾼 work-talk-test-line-feed (2026-12-29 사용자 결정). 배포와 끄는 법은 README.md
 * 운영 KV(LINE_KV)에서는 line_raw_queue 하나만 읽고, 쓰거나 지우지 않는다. 열쇠가 든 다른 값은 읽지 않는다.
 * 무료 계정의 cron 자리가 없어서 Durable Object 알람으로 다시 깨어난다. 평일 8~19시는 5분, 그 밖에는 30분마다.
 */
import { DurableObject } from 'cloudflare:workers';

const MIN = 60e3, DAY = 864e5;
const gap = (now) => { const d = new Date(now + 9 * 36e5), h = d.getUTCHours(), w = d.getUTCDay(); return (w && w < 6 && h >= 8 && h < 19 ? 5 : 30) * MIN; };

export class LineFeed extends DurableObject {
  async wake() { if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 1000); }
  async alarm() {
    const env = this.env, now = Date.now(), box = (await this.ctx.storage.get('box')) || { seen: [], state: { wait: [] } };
    if (env.FEED !== 'on') return;
    let next = gap(now);
    try {
      const from = Math.max(Date.parse(env.FEED_FROM), now - 2 * DAY), q = JSON.parse((await env.LINE_KV.get('line_raw_queue')) || '{}');
      const live = (q.items || []).filter((x) => x && x.id && Number(x.ts) >= from), had = new Set(box.seen);
      let items = live.filter((x) => !had.has(x.id)).slice(0, 30).map(({ id, ts, room, sender, text }) => ({ id, ts, room, sender, text }));
      for (let i = 0; i < 6 && (items.length || (i === 0 ? box.state.wait.length : next === MIN)); i++) {
        const res = await fetch(env.TARGET, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.FEED_KEY }, body: JSON.stringify({ items, state: { from, wait: box.state.wait } }) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const r = await res.json();
        box.seen = [...new Set([...box.seen, ...items.map((x) => x.id)])].filter((id) => live.some((x) => x.id === id));
        box.state = { wait: r.state.wait }; items = [];
        await this.ctx.storage.put('box', box);
        next = r.state.wait.length && !r.stop ? MIN : gap(now);
      }
    } catch (e) { console.error('[line-feed]', e && e.message); }
    await this.ctx.storage.setAlarm(Date.now() + next);
  }
}
export default {
  async fetch(request, env) { await env.FEEDER.get(env.FEEDER.idFromName('line')).wake(); return new Response(null, { status: 204 }); },
};
