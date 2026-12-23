export interface CriticalRuleConfig {
  enabled: boolean;
  successCondition: string;
  failureCondition?: string;
  successLabel?: string;
  failureLabel?: string;
}

export interface CriticalEvaluationContext {
  dice: ReadonlyArray<{ sides: number; value: number; sign: 1 | -1; kept?: boolean }>;
  diceSubtotal: number;
  modifier: number;
  total: number;
  critMin?: number;
}

export interface CriticalEvaluationResult {
  outcome: 'none' | 'critical_success' | 'critical_failure';
  label: string;
  ruleUsed: string;
  reason: string;
  successRule?: string;
  failureRule?: string;
}

export const CRITICAL_LIMITS = Object.freeze({
  maxExpressionLength: 240,
  maxTokens: 96,
  maxDepth: 24
} as const);

export const CRITICAL_VARIABLES_DOC: ReadonlyArray<{ name: string; description: string }> = [
  { name: 'dado', description: 'Valor do dado principal mantido (ou maior mantido)' },
  { name: 'maior_dado', description: 'Maior valor entre todos os dados rolados' },
  { name: 'menor_dado', description: 'Menor valor entre todos os dados rolados' },
  { name: 'soma_dados', description: 'Soma dos dados mantidos' },
  { name: 'total', description: 'Resultado final com modificadores' },
  { name: 'modificador', description: 'Total de modificadores numéricos aplicados' },
  { name: 'faces', description: 'Quantidade de faces do dado principal (ex.: 20)' },
  { name: 'qtd_dados', description: 'Quantidade total de dados rolados' },
  { name: 'qtd_mantidos', description: 'Quantidade de dados mantidos' },
  { name: 'margem_critico', description: 'Margem crítica da arma (ou faces do dado)' },
  { name: 'qtd_maximos', description: 'Quantos dados tiraram o valor máximo' },
  { name: 'qtd_minimos', description: 'Quantos dados tiraram 1' },
  { name: 'maximo', description: 'Verdadeiro se o dado principal tirou o valor máximo' },
  { name: 'minimo', description: 'Verdadeiro se o dado principal tirou 1' },
  { name: 'algum_maximo', description: 'Verdadeiro se algum dado tirou o valor máximo' },
  { name: 'algum_minimo', description: 'Verdadeiro se algum dado tirou 1' },
  { name: 'todos_maximos', description: 'Verdadeiro se todos os dados tiraram o máximo' },
  { name: 'todos_minimos', description: 'Verdadeiro se todos os dados tiraram 1' }
];

type TokenKind =
  | 'number'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma';

interface Token {
  kind: TokenKind;
  value: string;
}

const KNOWN_VARIABLES = new Set([
  'dado',
  'resultado_dado',
  'maior_dado',
  'max_dado',
  'menor_dado',
  'min_dado',
  'soma_dados',
  'total',
  'modificador',
  'faces',
  'qtd_dados',
  'num_dados',
  'qtd_mantidos',
  'margem_critico',
  'qtd_maximos',
  'qtd_minimos',
  'maximo',
  'eh_maximo',
  'minimo',
  'eh_minimo',
  'algum_maximo',
  'algum_minimo',
  'todos_maximos',
  'todos_minimos',
  'true',
  'verdadeiro',
  'false',
  'falso'
]);

const KNOWN_FUNCTIONS = new Set([
  'contar',
  'contar_min',
  'contar_max',
  'contar_mantidos_min',
  'abs',
  'min',
  'max',
  'floor',
  'ceil'
]);

function tokenize(source: string): Token[] {
  const input = source.trim();
  if (!input) return [];
  if (input.length > CRITICAL_LIMITS.maxExpressionLength) {
    throw new Error(
      `Expressão de crítico deve ter no máximo ${CRITICAL_LIMITS.maxExpressionLength} caracteres.`
    );
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (tokens.length >= CRITICAL_LIMITS.maxTokens) {
      throw new Error(`Expressão de crítico excede o limite de ${CRITICAL_LIMITS.maxTokens} elementos.`);
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '>=', '<='].includes(two)) {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-character operators and delimiters
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',' });
      i++;
      continue;
    }
    if (['!', '>', '<', '+', '-', '*', '/'].includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < input.length && /[0-9.]/.test(input[i]!)) i++;
      const text = input.slice(start, i);
      if (!/^\d+(?:\.\d+)?$/.test(text)) {
        throw new Error(`Número inválido na expressão de crítico: "${text}".`);
      }
      tokens.push({ kind: 'number', value: text });
      continue;
    }

    // Identifiers and keyword operators (and/or/not/e/ou/nao)
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i]!)) i++;
      const rawIdent = input.slice(start, i).toLowerCase();
      if (rawIdent === 'and' || rawIdent === 'e') {
        tokens.push({ kind: 'op', value: '&&' });
      } else if (rawIdent === 'or' || rawIdent === 'ou') {
        tokens.push({ kind: 'op', value: '||' });
      } else if (rawIdent === 'not' || rawIdent === 'nao') {
        tokens.push({ kind: 'op', value: '!' });
      } else {
        tokens.push({ kind: 'ident', value: rawIdent });
      }
      continue;
    }

    throw new Error(`Caractere não permitido na expressão de crítico: "${ch}".`);
  }

  return tokens;
}

type EvalValue = number | boolean;

function toNum(v: EvalValue): number {
  return typeof v === 'boolean' ? (v ? 1 : 0) : v;
}

function toBool(v: EvalValue): boolean {
  return typeof v === 'boolean' ? v : v !== 0;
}

function buildVariables(ctx: CriticalEvaluationContext): Record<string, EvalValue> {
  const positiveDice = ctx.dice.filter(d => d.sign >= 0);
  const pool = positiveDice.length > 0 ? positiveDice : [...ctx.dice];
  const keptDice = pool.filter(d => d.kept !== false);
  const primaryPool = keptDice.length > 0 ? keptDice : pool;

  const allValues = pool.map(d => d.value);
  const keptValues = primaryPool.map(d => d.value);
  const primaryDie =
    primaryPool.length > 0
      ? primaryPool.reduce((best, cur) => (cur.value > best.value ? cur : best), primaryPool[0]!)
      : null;

  const dado = primaryDie ? primaryDie.value : 0;
  const faces = primaryDie ? primaryDie.sides : 0;
  const maiorDado = allValues.length > 0 ? Math.max(...allValues) : 0;
  const menorDado = allValues.length > 0 ? Math.min(...allValues) : 0;
  const qtdDados = pool.length;
  const qtdMantidos = keptValues.length;
  const qtdMaximos = pool.filter(d => d.value === d.sides).length;
  const qtdMinimos = pool.filter(d => d.value === 1).length;
  const maximo = primaryDie ? primaryDie.value === primaryDie.sides : false;
  const minimo = primaryDie ? primaryDie.value === 1 : false;
  const margemCritico =
    ctx.critMin != null && Number.isFinite(ctx.critMin) ? ctx.critMin : faces || 20;

  return {
    dado,
    resultado_dado: dado,
    maior_dado: maiorDado,
    max_dado: maiorDado,
    menor_dado: menorDado,
    min_dado: menorDado,
    soma_dados: ctx.diceSubtotal,
    total: ctx.total,
    modificador: ctx.modifier,
    faces,
    qtd_dados: qtdDados,
    num_dados: qtdDados,
    qtd_mantidos: qtdMantidos,
    margem_critico: margemCritico,
    qtd_maximos: qtdMaximos,
    qtd_minimos: qtdMinimos,
    maximo,
    eh_maximo: maximo,
    minimo,
    eh_minimo: minimo,
    algum_maximo: qtdMaximos >= 1,
    algum_minimo: qtdMinimos >= 1,
    todos_maximos: qtdDados > 0 && qtdMaximos === qtdDados,
    todos_minimos: qtdDados > 0 && qtdMinimos === qtdDados,
    true: true,
    verdadeiro: true,
    false: false,
    falso: false
  };
}

/**
 * Safely parses and evaluates a declarative critical condition expression without eval or JS execution.
 */
export function evaluateCriticalExpression(
  expression: string,
  ctx: CriticalEvaluationContext
): { matched: boolean; referencedVars: Record<string, EvalValue> } {
  const tokens = tokenize(expression);
  if (tokens.length === 0) {
    return { matched: false, referencedVars: {} };
  }

  const vars = buildVariables(ctx);
  const referencedVars: Record<string, EvalValue> = {};
  const positiveDice = ctx.dice.filter(d => d.sign >= 0);
  const pool = positiveDice.length > 0 ? positiveDice : [...ctx.dice];
  const keptPool = pool.filter(d => d.kept !== false);

  let index = 0;
  let depth = 0;

  const peek = (): Token | undefined => tokens[index];
  const consume = (): Token => {
    const t = tokens[index];
    if (!t) throw new Error('Expressão de crítico incompleta.');
    index++;
    return t;
  };

  function enter(): void {
    depth++;
    if (depth > CRITICAL_LIMITS.maxDepth) {
      throw new Error('Expressão de crítico muito aninhada.');
    }
  }
  function leave(): void {
    depth--;
  }

  function parseOr(): EvalValue {
    let left = parseAnd();
    while (peek()?.kind === 'op' && peek()?.value === '||') {
      consume();
      const right = parseAnd();
      left = toBool(left) || toBool(right);
    }
    return left;
  }

  function parseAnd(): EvalValue {
    let left = parseComparison();
    while (peek()?.kind === 'op' && peek()?.value === '&&') {
      consume();
      const right = parseComparison();
      left = toBool(left) && toBool(right);
    }
    return left;
  }

  function parseComparison(): EvalValue {
    let left = parseAdditive();
    while (
      peek()?.kind === 'op' &&
      ['==', '!=', '>=', '<=', '>', '<'].includes(peek()!.value)
    ) {
      const op = consume().value;
      const right = parseAdditive();
      const l = toNum(left);
      const r = toNum(right);
      if (op === '==') left = l === r;
      else if (op === '!=') left = l !== r;
      else if (op === '>=') left = l >= r;
      else if (op === '<=') left = l <= r;
      else if (op === '>') left = l > r;
      else left = l < r;
    }
    return left;
  }

  function parseAdditive(): EvalValue {
    let left = parseMultiplicative();
    while (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const right = parseMultiplicative();
      left = op === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right);
    }
    return left;
  }

  function parseMultiplicative(): EvalValue {
    let left = parseUnary();
    while (peek()?.kind === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = consume().value;
      const right = parseUnary();
      const r = toNum(right);
      if (op === '/') {
        if (r === 0) throw new Error('Divisão por zero na condição de crítico.');
        left = toNum(left) / r;
      } else {
        left = toNum(left) * r;
      }
    }
    return left;
  }

  function parseUnary(): EvalValue {
    if (peek()?.kind === 'op' && peek()!.value === '!') {
      consume();
      enter();
      const value = !toBool(parseUnary());
      leave();
      return value;
    }
    if (peek()?.kind === 'op' && peek()!.value === '-') {
      consume();
      enter();
      const value = -toNum(parseUnary());
      leave();
      return value;
    }
    if (peek()?.kind === 'op' && peek()!.value === '+') {
      consume();
      enter();
      const value = toNum(parseUnary());
      leave();
      return value;
    }
    return parsePrimary();
  }

  function evalFunction(name: string, args: number[]): number {
    if (name === 'contar') {
      if (args.length !== 1) throw new Error('A função contar() exige exatamente 1 argumento.');
      return pool.filter(d => d.value === args[0]).length;
    }
    if (name === 'contar_min') {
      if (args.length !== 1) throw new Error('A função contar_min() exige exatamente 1 argumento.');
      return pool.filter(d => d.value >= args[0]!).length;
    }
    if (name === 'contar_max') {
      if (args.length !== 1) throw new Error('A função contar_max() exige exatamente 1 argumento.');
      return pool.filter(d => d.value <= args[0]!).length;
    }
    if (name === 'contar_mantidos_min') {
      if (args.length !== 1) throw new Error('A função contar_mantidos_min() exige exatamente 1 argumento.');
      return keptPool.filter(d => d.value >= args[0]!).length;
    }
    if (name === 'abs') {
      if (args.length !== 1) throw new Error('A função abs() exige 1 argumento.');
      return Math.abs(args[0]!);
    }
    if (name === 'floor') {
      if (args.length !== 1) throw new Error('A função floor() exige 1 argumento.');
      return Math.floor(args[0]!);
    }
    if (name === 'ceil') {
      if (args.length !== 1) throw new Error('A função ceil() exige 1 argumento.');
      return Math.ceil(args[0]!);
    }
    if (name === 'min') {
      if (args.length < 2) throw new Error('A função min() exige pelo menos 2 argumentos.');
      return Math.min(...args);
    }
    if (name === 'max') {
      if (args.length < 2) throw new Error('A função max() exige pelo menos 2 argumentos.');
      return Math.max(...args);
    }
    throw new Error(`Função não permitida na condição de crítico: "${name}".`);
  }

  function parsePrimary(): EvalValue {
    const token = peek();
    if (!token) throw new Error('Expressão de crítico incompleta.');

    if (token.kind === 'lparen') {
      consume();
      enter();
      const val = parseOr();
      leave();
      if (peek()?.kind !== 'rparen') {
        throw new Error('Parêntese ")" esperado na expressão de crítico.');
      }
      consume();
      return val;
    }

    if (token.kind === 'number') {
      consume();
      const num = Number(token.value);
      if (!Number.isFinite(num)) throw new Error(`Número inválido: "${token.value}".`);
      return num;
    }

    if (token.kind === 'ident') {
      consume();
      const name = token.value;
      if (peek()?.kind === 'lparen') {
        if (!KNOWN_FUNCTIONS.has(name)) {
          throw new Error(`Função desconhecida na expressão de crítico: "${name}".`);
        }
        consume(); // '('
        enter();
        const args: number[] = [];
        if (peek()?.kind !== 'rparen') {
          args.push(toNum(parseAdditive()));
          while (peek()?.kind === 'comma') {
            consume();
            args.push(toNum(parseAdditive()));
          }
        }
        if (peek()?.kind !== 'rparen') {
          throw new Error(`Parêntese ")" esperado ao chamar ${name}().`);
        }
        consume();
        leave();
        return evalFunction(name, args);
      }

      if (!KNOWN_VARIABLES.has(name)) {
        throw new Error(
          `Variável desconhecida na condição de crítico: "${name}". Consulte a lista de variáveis permitidas.`
        );
      }
      const val = vars[name]!;
      if (!['true', 'false', 'verdadeiro', 'falso'].includes(name)) {
        referencedVars[name] = val;
      }
      return val;
    }

    throw new Error(`Token inesperado na condição de crítico: "${token.value}".`);
  }

  const result = parseOr();
  if (index < tokens.length) {
    throw new Error(`Token inesperado na expressão de crítico: "${tokens[index]!.value}".`);
  }
  return { matched: toBool(result), referencedVars };
}

export function validateCriticalExpression(raw: unknown, { allowEmpty = true } = {}): string {
  if (raw == null || raw === '') {
    if (allowEmpty) return '';
    throw new Error('Informe uma condição de crítico válida.');
  }
  if (typeof raw !== 'string') {
    throw new Error('Condição de crítico deve ser um texto.');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    if (allowEmpty) return '';
    throw new Error('Informe uma condição de crítico válida.');
  }
  // Dry-run parse & evaluate on a safe sample context to catch syntax/unknown variables/div-by-zero
  evaluateCriticalExpression(trimmed, {
    dice: [{ sides: 20, value: 20, sign: 1, kept: true }],
    diceSubtotal: 20,
    modifier: 5,
    total: 25,
    critMin: 20
  });
  return trimmed;
}

export function validateCriticalRuleConfig(raw: unknown): CriticalRuleConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Configuração de crítico inválida.');
  }
  const obj = raw as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const successCondition = validateCriticalExpression(obj.successCondition ?? '', {
    allowEmpty: !enabled
  });
  const failureCondition = validateCriticalExpression(obj.failureCondition ?? '', {
    allowEmpty: true
  });
  const successLabel =
    typeof obj.successLabel === 'string' && obj.successLabel.trim()
      ? obj.successLabel.trim().slice(0, 60)
      : undefined;
  const failureLabel =
    typeof obj.failureLabel === 'string' && obj.failureLabel.trim()
      ? obj.failureLabel.trim().slice(0, 60)
      : undefined;

  return {
    enabled,
    successCondition,
    ...(failureCondition ? { failureCondition } : {}),
    ...(successLabel ? { successLabel } : {}),
    ...(failureLabel ? { failureLabel } : {})
  };
}

function formatVarValues(vars: Record<string, EvalValue>): string {
  const entries = Object.entries(vars);
  if (entries.length === 0) return '';
  return entries
    .map(([k, v]) => `${k} = ${typeof v === 'boolean' ? (v ? 'sim' : 'não') : v}`)
    .join(', ');
}

export function evaluateCriticalRule(
  rule: CriticalRuleConfig | null | undefined,
  ctx: CriticalEvaluationContext
): CriticalEvaluationResult | undefined {
  if (!rule || !rule.enabled) return undefined;
  const successExpr = (rule.successCondition || '').trim();
  const failureExpr = (rule.failureCondition || '').trim();
  if (!successExpr && !failureExpr) return undefined;

  const successLabel = rule.successLabel || 'Sucesso Crítico';
  const failureLabel = rule.failureLabel || 'Falha Crítica';

  if (successExpr) {
    const res = evaluateCriticalExpression(successExpr, ctx);
    const varSummary = formatVarValues(res.referencedVars);
    if (res.matched) {
      return {
        outcome: 'critical_success',
        label: successLabel,
        ruleUsed: successExpr,
        reason: `Condição "${successExpr}" atendida${varSummary ? ` (${varSummary})` : ''}.`,
        successRule: successExpr,
        ...(failureExpr ? { failureRule: failureExpr } : {})
      };
    }
  }

  if (failureExpr) {
    const res = evaluateCriticalExpression(failureExpr, ctx);
    const varSummary = formatVarValues(res.referencedVars);
    if (res.matched) {
      return {
        outcome: 'critical_failure',
        label: failureLabel,
        ruleUsed: failureExpr,
        reason: `Condição "${failureExpr}" atendida${varSummary ? ` (${varSummary})` : ''}.`,
        ...(successExpr ? { successRule: successExpr } : {}),
        failureRule: failureExpr
      };
    }
  }

  // Neither matched — still provide clear transparent feedback on why it was not critical!
  const activeExpr = successExpr || failureExpr;
  const diag = evaluateCriticalExpression(activeExpr, ctx);
  const varSummary = formatVarValues(diag.referencedVars);
  return {
    outcome: 'none',
    label: 'Rolagem normal',
    ruleUsed: activeExpr,
    reason: `Condição "${activeExpr}" não atendida${varSummary ? ` (${varSummary})` : ''}.`,
    ...(successExpr ? { successRule: successExpr } : {}),
    ...(failureExpr ? { failureRule: failureExpr } : {})
  };
}
