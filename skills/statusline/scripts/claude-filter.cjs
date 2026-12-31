const { bar, FILLED, EMPTY } = require("./style.cjs");
const SGR = '(?:\\x1b\\[[0-9;]*m)*';
const RESET = '\x1b[0m', DIM = '\x1b[2m';
const CONTEXT = ['Context', 'Contexto', '上下文']; // the HUD's own languages

function apiLeft(api, label) {
  const window = { Weekly: api?.weekly, '5h': api?.five_hour }[label ?? '5h'];
  return window && window.resets_at > Date.now() ? 100 - window.used : null;
}

function filter(input, api = null) {
  let out = input;
  try {
    const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').replace(/\x1b\]8;;[^\x1b]*\x1b\\/g, '').trim();
    const segment = new RegExp(
      `(?:(\\x1b\\[[0-9;]+m)([^\\x1b]+)\\x1b\\[0m )?${SGR}([${FILLED}${EMPTY}](?:${SGR}[${FILLED}${EMPTY}])*)${SGR} ${SGR}(\\d+)%${SGR}`,
      'g',
    );
    out = input.split('\n').map((line) => {
      if (!line.includes(FILLED) && !line.includes(EMPTY)) {
        const text = plain(line);
        const worktree = line.match(/ \x1b\[[0-9;]*m⎇ ([^\x1b]+)\x1b\[0m/);
        if (worktree && text.includes(`│ ${worktree[1]} git:(`)) return line.replace(worktree[0], '');
        if (/^✓ .+\([^)]*\)$/.test(text) && !/\(\d+\/\d+\)$/.test(text) && !text.includes(' | ')) return null;
        const parts = line.split(' | ');
        const kept = parts.filter((part) => !/^✓ .+ ×\d+$/.test(plain(part)) && !/^\+\d+ more$/.test(plain(part)));
        if (kept.length === parts.length) return line;
        return kept.length > 0 ? kept.join(' | ') : null;
      }
      const compactions = line.match(/ │ \x1b\[2mCompactions: (\d+)\x1b\[0m/);
      if (compactions) {
        line = line.replace(compactions[0], '')
          .replace(/(Context\x1b\[0m [^%]*%(?:\x1b\[0m)?)/, `$1 \x1b[2m(${compactions[1]})\x1b[0m`);
      }
      return line
        // The HUD pads the labels of a narrow terminal, and leaves the name of the five hours out there.
        .replace(new RegExp(`Usage +(?=\\x1b\\[0m ${SGR}[${FILLED}${EMPTY}])`, 'g'), '5h')
        .replace(new RegExp(`(${SGR})Usage *(${SGR})[ \\u00a0]`, 'g'), '')
        .replace(segment, (all, tone, label, rawBar, shown) => {
          label = label?.trim();
          const isContext = CONTEXT.includes(label);
          let value = Number(shown);
          const left = isContext ? null : apiLeft(api, label);
          if (left !== null) value = Math.min(value, left);
          const meter = bar(value, isContext);
          const color = `\x1b[38;2;${meter.rgb.join(";")}m`;
          const name = label ? `${tone}${label}${RESET} ` : '';
          return `${name}${color}${meter.filled}${DIM}${meter.empty}${RESET} ${color}${value}%${RESET}`;
        })
        .replace(/(\d+)d(?:[ \u00a0](\d+)h)?(?:[ \u00a0]\d+m)?(?=\))/g, (_, d, h) => `${Number(d) * 24 + Number(h ?? 0)}h`);
    }).filter((line) => line !== null).join('\n');
  } catch {}
  return out;
}
module.exports = { filter };
