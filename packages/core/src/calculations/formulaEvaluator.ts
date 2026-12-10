export function mod(score: unknown): number {
  const n = Number(score);
  if (!Number.isFinite(n)) return NaN;
  return Math.floor((n - 10) / 2);
}

export function modStr(score: unknown): string {
  const m = mod(score);
  return `${m >= 0 ? '+' : ''}${m}`;
}

export function proficiencyBonus(level: unknown): number {
  const lvl = Math.max(1, Math.min(20, Number(level) || 1));
  return 2 + Math.floor((lvl - 1) / 4);
}

export function clamp(current: unknown, max: unknown): number {
  const c = Number(current) || 0;
  const m = Number(max) || 0;
  return Math.max(0, Math.min(c, m));
}

export function percent(current: unknown, max: unknown): number {
  const m = Number(max) || 0;
  if (m <= 0) return 0;
  return Math.max(0, Math.min(100, (Number(current) / m) * 100));
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  abs: Math.abs,
  min: Math.min,
  max: Math.max
};

/** Arithmetic grammar only: unknown variables, member access and non-finite results are rejected. */
export function evaluate(expression: unknown, variables: Record<string, unknown> = {}): number {
  const source = String(expression ?? '').replace(/\s+/g, '');
  if (source.length > 2000) throw new Error('A fórmula é muito longa.');
  if (!source) throw new Error('A fórmula está vazia.');

  const tokens = source.match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|[()+\-*/,]/g) || [];
  if (tokens.join('') !== source) throw new Error('A fórmula contém caracteres inválidos.');

  const context: Record<string, number> = {};
  for (const key of Object.keys(variables || {})) {
    context[key.toUpperCase()] = Number(variables[key]);
  }
  let index = 0;

  function consume(expected?: string): string | undefined {
    const token = tokens[index];
    if (expected && token !== expected) throw new Error(`Esperado "${expected}".`);
    index += 1;
    return token;
  }

  function primary(): number {
    const token = tokens[index];
    if (token === '(') {
      consume('(');
      const value = addition();
      consume(')');
      return value;
    }
    if (/^\d/.test(token || '')) {
      consume();
      return Number(token);
    }
    if (token && /^[A-Za-z_]/.test(token)) {
      consume();
      const name = token.toUpperCase();
      if (tokens[index] !== '(') {
        if (!Object.prototype.hasOwnProperty.call(context, name)) throw new Error(`Variável desconhecida: ${token}.`);
        const resolved = context[name]!;
        if (!Number.isFinite(resolved)) throw new Error(`Variável sem valor numérico válido: ${token}.`);
        return resolved;
      }
      const lower = token.toLowerCase();
      const fn = FUNCTIONS[lower];
      if (!fn) throw new Error(`Função desconhecida: ${token}.`);
      consume('(');
      const args = [addition()];
      while (tokens[index] === ',') {
        consume(',');
        args.push(addition());
      }
      consume(')');
      if (!['min', 'max'].includes(lower) && args.length !== 1) {
        throw new Error(`A função ${token} exige um argumento.`);
      }
      return fn(...args);
    }
    throw new Error('Valor esperado na fórmula.');
  }

  function unary(): number {
    if (tokens[index] === '+') { consume('+'); return unary(); }
    if (tokens[index] === '-') { consume('-'); return -unary(); }
    return primary();
  }

  function multiplication(): number {
    let value = unary();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = consume();
      const right = unary();
      if (operator === '/' && right === 0) throw new Error('Divisão por zero.');
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  }

  function addition(): number {
    let value = multiplication();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = consume();
      const right = multiplication();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = addition();
  if (index !== tokens.length) throw new Error(`Token inesperado: ${tokens[index]}.`);
  if (!Number.isFinite(result)) throw new Error('A fórmula não produziu um número válido.');
  return result;
}

export function formulaReferences(expression: unknown): string[] {
  const matches = String(expression).match(/[A-Za-z_][A-Za-z0-9_]*(?![A-Za-z0-9_])/g) || [];
  return [
    ...new Set(
      matches
        .filter(name => !['floor', 'ceil', 'round', 'abs', 'min', 'max'].includes(name.toLowerCase()))
        .map(name => name.toUpperCase())
    )
  ];
}
