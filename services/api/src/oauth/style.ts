/**
 * The look of the approval page: Chartroom, chapter 17, as mockups/screens/agentnative/OAuthApprove.html
 * draws it. It stands in the page itself, and the page's policy allows this text alone, by its hash.
 */
import { createHash } from 'node:crypto';

export const css = `
:root{--paper:#F1F4F0;--chart:#F8FAF7;--card:#FFFFFF;--wash:#E8EDE7;--wash-2:#DCE3DB;--line:#D3DAD2;--line-2:#B4BEB5;--ink:#0C1A1D;--ink-2:#38494B;--ink-3:#586869;--brand:#A51F78;--brand-ink:#7A1458;--on-brand:#FFFFFF;--sea:#1F47C7;--sea-ink:#18379B;--sea-wash:#E2E8FB;--ok:#14734A;--wait:#855600;--wait-wash:#FAEFD0;--danger:#B0221A;--danger-wash:#FAE3E0;--buff:#F2E8C6;--fd:"Bricolage Grotesque","Avenir Next","Segoe UI",system-ui,sans-serif;--ft:"IBM Plex Sans","Helvetica Neue","Segoe UI",system-ui,sans-serif;--fm:"IBM Plex Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace;color-scheme:light}
:root[data-theme=night]{--paper:#091114;--chart:#0D171B;--card:#111D22;--wash:#17262C;--wash-2:#1F3138;--line:#22343B;--line-2:#3A5058;--ink:#E5EDEB;--ink-2:#B1C0BF;--ink-3:#8A9DA2;--brand:#EE74BF;--brand-ink:#F6A6D8;--on-brand:#22061A;--sea:#86A6FF;--sea-ink:#AFC4FF;--sea-wash:#16234A;--ok:#55CF92;--wait:#F0C150;--wait-wash:#33280B;--danger:#FF8073;--danger-wash:#3B1512;--buff:#2B2713;color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
body,h1,h2,p,ul,dl,dd{margin:0;padding:0}
ul{list-style:none}
body{min-height:100vh;display:flex;flex-direction:column;font:14px/20px var(--ft);color:var(--ink);background:var(--paper);-webkit-font-smoothing:antialiased}
a{color:var(--sea-ink);text-decoration:underline;text-decoration-color:var(--line-2);text-underline-offset:3px}
:focus-visible{outline:2px solid var(--sea);outline-offset:2px}
.ic{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ic.s14{width:14px;height:14px}.ic.s24{width:24px;height:24px}
.row{display:flex;align-items:center;gap:8px}.row.top{align-items:flex-start}.row.wrap{flex-wrap:wrap}
.col{display:flex;flex-direction:column;gap:8px}
.grow{flex:1 1 0;min-width:0}
.small{font-size:12px;line-height:17px}.xs{font-size:11px;line-height:16px}
.dim{color:var(--ink-2)}.faint{color:var(--ink-3)}.strong{font-weight:600}
.mono{font-family:var(--fm);overflow-wrap:anywhere}
.eyebrow{font:500 10px/16px var(--fm);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
header{display:flex;align-items:center;gap:10px;min-height:56px;padding:8px 24px;border-bottom:1px solid var(--line);background:var(--chart)}
.logo{width:26px;height:26px;flex:none}.logo .hand{stroke:var(--brand)}.logo .mark{fill:var(--brand)}
.wordmark{font:700 17px/24px var(--fd);letter-spacing:-.02em}.wordmark b{color:var(--brand)}
.av{flex:none;width:24px;height:24px;border-radius:50%;background:var(--wash-2);display:grid;place-items:center;font-size:10.5px;font-weight:600}
main{flex:1;width:100%;max-width:1088px;margin:0 auto;padding:40px 24px 64px;display:flex;flex-direction:column;gap:20px}
main.narrow{max-width:560px}
.address{align-self:center;max-width:100%;padding:5px 12px 5px 10px;border:1px solid var(--line);border-radius:999px;background:var(--card)}
.address .ic{color:var(--ok)}
.hero{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px}
.pair{display:flex;align-self:stretch;justify-content:center}
.end{display:flex;flex-direction:column;align-items:center;gap:6px;flex:0 1 150px;min-width:0;overflow-wrap:anywhere}
.wire{display:flex;flex-direction:column;align-items:center;gap:4px;flex:0 1 220px;padding-top:14px}
.wire .row{align-self:stretch;gap:0}.wire .dash{flex:1;border-top:2px dashed var(--sea)}
.wire .key{display:flex;padding:4px 9px;border:1px solid var(--line-2);border-radius:999px;background:var(--card);color:var(--ink-2)}
.tile{width:52px;height:52px;border-radius:12px;display:grid;place-items:center;font:700 24px/1 var(--fd);background:var(--ink);color:var(--paper)}
.tile.agent{background:var(--sea);color:var(--card)}
.tile.s{width:28px;height:28px;border-radius:6px;font-size:14px;flex:none}
h1{font:600 30px/36px var(--fd);letter-spacing:-.02em;max-width:22ch;margin-top:8px;text-wrap:balance}
h2{font-size:14px;line-height:20px;font-weight:600;flex:1 1 auto}
.lead{font-size:16px;line-height:24px;color:var(--ink-2);max-width:58ch;text-wrap:pretty}
.split{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}
.primary,.aside{min-width:0;display:flex;flex-direction:column;gap:16px}
.primary{flex:999 1 min(560px,100%)}.aside{flex:1 1 300px}
.card{background:var(--card);border:1px solid var(--line);border-radius:6px;min-width:0}
.card-h{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;min-height:44px;padding:8px 16px;border-bottom:1px solid var(--line)}
.card-b{padding:16px}
.card-f{display:flex;align-items:flex-start;gap:8px;padding:10px 16px;border-top:1px solid var(--line);color:var(--ink-2);font-size:12.5px}
.card-f .ic{margin-top:3px}
.card-f.wait{background:var(--wait-wash);color:var(--wait)}
dl{display:grid;grid-template-columns:minmax(80px,max-content) 1fr;gap:6px 16px;font-size:13px}
dt{color:var(--ink-3)}dd{min-width:0;overflow-wrap:anywhere}
.li{display:flex;align-items:flex-start;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line);color:inherit;text-decoration:none}
.li:last-child{border-bottom:0}
a.li:hover,label.li:hover{background:var(--chart)}label.li{cursor:pointer}
.li:has(input:checked),.li[aria-current=true]{background:var(--chart);box-shadow:inset 0 0 0 1.5px var(--ink)}
.li .body{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:6px}
.li.mid{align-items:center}
input[type=radio]{appearance:none;width:16px;height:16px;margin:2px 0 0;border:1.5px solid var(--line-2);border-radius:50%;flex:none;background:var(--card)}
input[type=radio]:checked{border:5px solid var(--brand)}
.tag{display:inline-flex;align-items:center;min-height:20px;padding:0 6px;border-radius:3px;border:1px solid var(--line-2);font:11px/16px var(--fm);color:var(--ink-2);background:var(--card);white-space:nowrap}
.tag.write{background:var(--wash-2);border-color:transparent;color:var(--ink)}
.tag.danger{background:var(--danger-wash);border-color:transparent;color:var(--danger)}
.tag.buff{background:var(--buff);border-color:transparent;color:var(--ink)}
.tag.ok{border-color:var(--ok);color:var(--ok)}
.tag.ink{background:var(--ink);border-color:var(--ink);color:var(--paper)}
.note{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:6px;font-size:13px;background:var(--sea-wash);color:var(--sea-ink)}
.note.danger{background:var(--danger-wash);color:var(--danger)}
.note .ic{margin-top:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px;border-radius:6px;border:1px solid var(--line-2);background:var(--card);color:var(--ink);font:500 14px/20px var(--ft);text-decoration:none;cursor:pointer}
.btn.primary-act{background:var(--brand);border-color:var(--brand);color:var(--on-brand)}
.acts .btn{flex:1 1 140px}.acts .primary-act{flex:2 1 240px}
.at{display:none}
form:has(#level-read_only:checked) .at-read_only,form:has(#level-operate:checked) .at-operate,form:has(#level-administer:checked) .at-administer{display:inline}
form:has(input[name=level]:checked) .at-none{display:none}
.tl li{position:relative;padding:0 0 16px 22px}
.tl li:last-child{padding-bottom:0}
.tl li::before{content:"";position:absolute;left:5px;top:14px;bottom:-4px;width:1px;background:var(--line-2)}
.tl li:last-child::before{display:none}
.tl li::after{content:"";position:absolute;left:1px;top:5px;width:9px;height:9px;border-radius:50%;background:var(--card);border:1.5px solid var(--ink-3)}
.tl li.sea::after{border-color:var(--sea);background:var(--sea)}.tl li.danger::after{border-color:var(--danger);background:var(--danger)}
.when{font:11px/16px var(--fm);color:var(--ink-3)}
.figure{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;margin-bottom:12px}
.figure b{font:600 32px/34px var(--fd);letter-spacing:-.02em;white-space:nowrap}
.radio{width:16px;height:16px;border:5px solid var(--brand);border-radius:50%;flex:none;background:var(--card)}
.foot{justify-content:center;text-align:center}
.center{text-align:center}
header .small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media (max-width:820px){header{padding:8px 16px}header .dim{display:none}main{padding:24px 16px 48px}h1{font-size:24px;line-height:30px}}
`.trim();

const cssHash = createHash('sha256').update(css).digest('base64');

/**
 * What the page may load and where its form may lead. A browser holds the redirect that answers the form to
 * `form-action` too, so the client's return address is in it.
 */
export function pagePolicy(returnsTo: string | null): string {
  const url = returnsTo === null ? null : new URL(returnsTo);
  // A policy cannot name an IPv6 address, so for [::1] it names the scheme.
  const target = url === null ? '' : ` ${url.hostname.startsWith('[') ? url.protocol : url.origin}`;
  return [
    "default-src 'none'",
    `style-src 'sha256-${cssHash}'`,
    `form-action 'self'${target}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join('; ');
}
