/**
 * 控制器和曲线里的算式，写法和 CCP 公开的 carbonengine/trinity（MIT）用的一样。纯函数。
 * 看不懂的算 0。
 */

const TOKENS =
  /\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|"[^"]*"|[A-Za-z_]\w*|\|\||&&|[=!<>]=|[?:<>()+\-*/%^,!]/gi;

const CONSTANTS = { pi: Math.PI, pi2: 2 * Math.PI };
const FUNCTIONS = {
  min: Math.min,
  max: Math.max,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  pow: Math.pow,
  exp: Math.exp,
  log: Math.log,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  rint: Math.round,
  sign: Math.sign,
  clamp: (value, low, high) => Math.min(high, Math.max(low, value)),
  lerp: (from, to, part) => from + (to - from) * part,
  radians: (degrees) => (degrees * Math.PI) / 180,
};
/** 一直抖动的：实时运行时由 live.mjs 给，没有给的取平均值 */
const AVERAGES = { noise: () => 0.5, fractal: () => 0.5 };

/** 两个数的运算，从最先算的排起；真是 1，假是 0 */
const BINARY = [
  { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b },
  { '+': (a, b) => a + b, '-': (a, b) => a - b },
  {
    '<': (a, b) => Number(a < b),
    '>': (a, b) => Number(a > b),
    '<=': (a, b) => Number(a <= b),
    '>=': (a, b) => Number(a >= b),
  },
  { '==': (a, b) => Number(a === b), '!=': (a, b) => Number(a !== b) },
  { '&&': (a, b) => Number(Boolean(a) && Boolean(b)) },
  { '||': (a, b) => Number(Boolean(a) || Boolean(b)) },
];

/** 算式 → 给变量就能算的函数；写错的是 undefined */
function parse(expression) {
  const tokens = expression.match(TOKENS) ?? [];
  if (tokens.join('') !== expression.replace(/\s/g, '')) {
    // 引号里可以有空格
    if (tokens.join('').replace(/\s/g, '') !== expression.replace(/\s/g, '')) return undefined;
  }
  let i = 0;
  const take = (token) => {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  };
  const need = (token) => {
    if (!take(token)) throw new SyntaxError(expression);
  };

  /** 单独一个带引号的参数，照原样传给函数 */
  const name = () => {
    const [text, after] = tokens.slice(i, i + 2);
    if (!text?.startsWith('"') || (after !== ',' && after !== ')')) return undefined;
    i++;
    return () => text.slice(1, -1);
  };
  const single = () => {
    const token = tokens[i++];
    if (token === '(') {
      const inner = choice();
      need(')');
      return inner;
    }
    // 引号里是动画、曲线组的名称，只当作函数的参数
    if (token?.startsWith('"')) return () => 0;
    if (/^[\d.]/.test(token ?? '')) return () => Number(token);
    if (!/^\w/.test(token ?? '')) throw new SyntaxError(expression);
    if (!take('(')) {
      return (terms) => {
        const value = terms[token] ?? CONSTANTS[token] ?? 0;
        return typeof value === 'number' ? value : 0;
      };
    }
    const args = [];
    if (!take(')')) {
      do args.push(name() ?? choice());
      while (take(','));
      need(')');
    }
    return (terms) => {
      const run = FUNCTIONS[token] ?? terms[token] ?? AVERAGES[token];
      return typeof run === 'function' ? run(...args.map((arg) => arg(terms))) : 0;
    };
  };
  const power = () => {
    const base = single();
    if (!take('^')) return base;
    const exponent = unary();
    return (terms) => base(terms) ** exponent(terms);
  };
  const unary = () => {
    if (take('+')) return unary();
    if (take('-')) {
      const value = unary();
      return (terms) => -value(terms);
    }
    if (take('!')) {
      const value = unary();
      return (terms) => Number(!value(terms));
    }
    return power();
  };
  const binary = (level) => {
    if (level < 0) return unary();
    let left = binary(level - 1);
    while (Object.hasOwn(BINARY[level], tokens[i] ?? '')) {
      const run = BINARY[level][tokens[i++]];
      const [a, b] = [left, binary(level - 1)];
      left = (terms) => run(a(terms), b(terms));
    }
    return left;
  };
  const choice = () => {
    const test = binary(BINARY.length - 1);
    if (!take('?')) return test;
    const yes = choice();
    need(':');
    const no = choice();
    return (terms) => (test(terms) ? yes : no)(terms);
  };

  const whole = choice();
  if (i < tokens.length) throw new SyntaxError(expression);
  return whole;
}

/** 同一条算式每一刻都要算，只读一遍 */
const known = new Map();
function compiled(expression) {
  if (!known.has(expression)) {
    let run;
    try {
      run = parse(expression);
    } catch {
      // 写错的当 0
    }
    known.set(expression, run);
  }
  return known.get(expression);
}

/** @param terms 算式里能用的变量和函数 */
export function evaluate(expression, terms) {
  const value = compiled(expression)?.(terms) ?? 0;
  return Number.isFinite(value) ? value : 0;
}

/** 0 到 1 之间的数，看着随机，同一个编号每次一样 */
export const hashed = (seed) => {
  const wave = Math.sin((seed + 1) * 12.9898) * 43758.5453;
  return wave - Math.floor(wave);
};

/** 一条曲线用的随机数：客户端每次打开都不同，这里固定下来 */
export function randomFor(seed) {
  const share = hashed(seed);
  const between = (low, high) => low + (high - low) * share;
  return { randconst: between, randomConstant: between, random: between, randhash: between };
}
