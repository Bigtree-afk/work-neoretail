/**
 * LINE 글을 테스트 메신저로 나르는 일꾼 (2026-12-29 사용자 결정). 하는 일은 functions/_shared/line-feed.js
 *
 * 운영 KV(LINE_KV)에서는 line_raw_queue 하나만 읽는다. 쓰거나 지우지 않는다. 방 이름은 테스트 DB talk_state 의 line_rooms 에 둔다 (운영의 line_config 에는 열쇠도 있어서 읽지 않는다).
 * 무료 계정의 cron 자리가 없어서 Durable Object 알람으로 스스로 다시 깨어난다. 업무 시간 5분, 그 밖에는 30분마다.
 * 주소로 부르면 알람이 걸려 있는지만 확인한다. 돌려주는 내용은 없다.
 * 끄는 법: wrangler.toml 의 FEED = "off" (다음에 깨어날 때 멈춘다)
 */
import { DurableObject } from 'cloudflare:workers';
import { feedLine } from '../../../../functions/_shared/line-feed.js';

const MIN = 60e3;
const kst = (now) => new Date(now + 9 * 36e5);
const nextIn = (now) => { const d = kst(now), h = d.getUTCHours(), w = d.getUTCDay(); return (w >= 1 && w <= 5 && h >= 8 && h < 19 ? 5 : 30) * MIN; };

export class LineFeed extends DurableObject {
  async wake() { if (this.env.FEED !== 'off' && !(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 1000); }
  async alarm() {
    if (this.env.FEED === 'off') return;
    const now = Date.now(); let more = false;
    try {
      const state = (await this.ctx.storage.get('state')) || { from: Date.parse(this.env.FEED_FROM) };
      const q = JSON.parse((await this.env.LINE_KV.get('line_raw_queue')) || '{}');
      const r = await feedLine(this.env, Array.isArray(q) ? q : q.items || [], state, now);
      await this.ctx.storage.put('state', r.state);
      more = r.state.wait.length > 0 && !r.stop;
      console.log('[line-feed]', JSON.stringify({ added: r.added, done: r.done.length, wait: r.state.wait.length, stop: r.stop }));
    } catch (e) { console.error('[line-feed]', e && e.message); }
    await this.ctx.storage.setAlarm(Date.now() + (more ? MIN : nextIn(now)));
  }
}
export default {
  async fetch(request, env) { await env.FEEDER.get(env.FEEDER.idFromName('line')).wake(); return new Response(null, { status: 204 }); },
};
