const idPattern = '[A-Za-z_][A-Za-z_0-9]*';
const assignment = new RegExp('^(let|set) (' + idPattern + ')\\s*=\\s*(.+)$');
const precedence = new Map([
  ['or', 1], ['and', 2], ['==', 3], ['!=', 3], ['<', 4], ['<=', 4], ['>', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6]
]);
const maxSteps = 50_000;
const maxString = 32_768;
const maxDepth = 30;
const reserved = new Set(['and', 'or', 'not', 'true', 'false', 'input', 'number', 'text', 'length']);

function parseExpression(source, error) {
  const pattern = /\s*(?:"(?:[^"\\]|\\.)*"|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|[+*/%()<>-])/y;
  const tokens = [];
  for (let index = 0; index < source.length;) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw error('Invalid expression near ' + source.slice(index, index + 16));
    index = pattern.lastIndex;
    tokens.push(match[0].trim());
    if (tokens.length > 256) throw error('This expression is too long.');
  }
  let position = 0;
  function expect(token) {
    if (tokens[position++] !== token) throw error('Expected ' + token + '.');
  }
  function expression(minimum, depth) {
    if (depth > maxDepth) throw error('Expressions are nested too deeply.');
    const token = tokens[position++];
    if (!token) throw error('Expected a value.');
    let left;
    if (token === '(') {
      left = expression(1, depth + 1);
      expect(')');
    } else if (token === '-' || token === 'not') {
      left = {op: 'unary', token, value: expression(7, depth + 1)};
    } else if (token.startsWith('"')) {
      try {
        left = {op: 'literal', value: JSON.parse(token)};
      } catch {
        throw error('Invalid string escape.');
      }
    } else if (/^\d/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw error('Number is out of range.');
      left = {op: 'literal', value};
    } else if (token === 'true' || token === 'false') {
      left = {op: 'literal', value: token === 'true'};
    } else if (/^[A-Za-z_]/.test(token) && !['and', 'or'].includes(token)) {
      if (tokens[position] === '(') {
        position++;
        const value = token === 'input' ? null : expression(1, depth + 1);
        expect(')');
        left = {op: 'call', token, value};
      } else {
        left = {op: 'variable', token};
      }
    } else {
      throw error('Expected a value.');
    }
    for (let priority; (priority = precedence.get(tokens[position])) >= minimum;) {
      const operator = tokens[position++];
      left = {op: 'binary', token: operator, left, right: expression(priority + 1, depth + 1)};
    }
    return left;
  }

  const result = expression(1, 0);
  if (position !== tokens.length) throw error('Unexpected ' + tokens[position] + '.');
  return result;
}

function parse(source) {
  const root = [];
  const stack = [{nodes: root, node: null}];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const number = i + 1;
    const error = message => new Error('Line ' + number + ' · ' + message);
    const frame = stack.at(-1);
    const assign = assignment.exec(line);
    const block = /^(if|repeat)\s+(.+)$/.exec(line);
    if (line === 'end') {
      if (!frame.node) throw error('Unexpected end.');
      stack.pop();
    } else if (line === 'else') {
      if (frame.node?.op !== 'if' || frame.node.alternate) throw error('Unexpected else.');
      frame.node.alternate = [];
      frame.nodes = frame.node.alternate;
    } else if (assign) {
      const [, op, name, value] = assign;
      if (reserved.has(name)) throw error(name + ' is reserved.');
      frame.nodes.push({op, name, number, value: parseExpression(value, error)});
    } else if (line.startsWith('print ')) {
      frame.nodes.push({op: 'print', number, value: parseExpression(line.slice(6).trim(), error)});
    } else if (block) {
      if (stack.length > maxDepth) throw error('Blocks are nested too deeply.');
      const node = {op: block[1], number, value: parseExpression(block[2], error), nodes: []};
      frame.nodes.push(node);
      stack.push({node, nodes: node.nodes});
    } else {
      throw error('Expected let, set, print, repeat, if, else or end.');
    }
  }
  if (stack.length !== 1) throw new Error('Line ' + stack.at(-1).node.number + ' · This block needs an end.');
  return root;
}

export function runRedmont(source, stdin, print) {
  const variables = new Map();
  const input = stdin ? stdin.split(/\r?\n/) : [];
  let nextInput = 0;
  let steps = 0;
  const tick = () => {
    if (++steps > maxSteps) throw new Error('Execution exceeded the step limit.');
  };
  function evaluate(node, error) {
    tick();
    const numeric = value => {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw error('Expected a finite number.');
      return value;
    };
    switch (node.op) {
      case 'literal': return node.value;
      case 'variable':
        if (!variables.has(node.token)) throw error(node.token + ' is undefined.');
        return variables.get(node.token);
      case 'unary': {
        const value = evaluate(node.value, error);
        return node.token === '-' ? -numeric(value) : !value;
      }
      case 'call': {
        if (node.token === 'input') return input[nextInput++] || '';
        const value = evaluate(node.value, error);
        if (node.token === 'number') return numeric(Number(value));
        if (node.token === 'text') return String(value);
        if (node.token === 'length') return String(value).length;
        throw error('Unknown function ' + node.token + '.');
      }
      case 'binary': {
        const left = evaluate(node.left, error);
        if (node.token === 'and') return Boolean(left) && Boolean(evaluate(node.right, error));
        if (node.token === 'or') return Boolean(left) || Boolean(evaluate(node.right, error));
        const right = evaluate(node.right, error);
        switch (node.token) {
          case '+':
            if (typeof left === 'string' || typeof right === 'string') {
              if (String(left).length + String(right).length > maxString) throw error('String is too long.');
              return String(left) + String(right);
            }
            return numeric(numeric(left) + numeric(right));
          case '-': return numeric(numeric(left) - numeric(right));
          case '*': return numeric(numeric(left) * numeric(right));
          case '/': return numeric(numeric(left) / numeric(right));
          case '%': return numeric(numeric(left) % numeric(right));
          case '==': return left === right;
          case '!=': return left !== right;
          case '<': return numeric(left) < numeric(right);
          case '<=': return numeric(left) <= numeric(right);
          case '>': return numeric(left) > numeric(right);
          case '>=': return numeric(left) >= numeric(right);
        }
      }
    }
    throw error('Invalid expression.');
  }

  function execute(nodes) {
    for (const node of nodes) {
      tick();
      const error = message => new Error('Line ' + node.number + ' · ' + message);
      const value = evaluate(node.value, error);
      if (node.op === 'let' || node.op === 'set') {
        if (node.op === 'let' && variables.has(node.name)) throw error(node.name + ' is already defined.');
        if (node.op === 'set' && !variables.has(node.name)) throw error(node.name + ' is undefined.');
        variables.set(node.name, value);
      } else if (node.op === 'print') {
        print(String(value));
      } else if (node.op === 'if') {
        execute(value ? node.nodes : node.alternate || []);
      } else if (node.op === 'repeat') {
        if (!Number.isInteger(value) || value < 0 || value > 10_000) throw error('Repeat expects 0–10,000 iterations.');
        for (let i = 0; i < value; i++) {
          tick();
          execute(node.nodes);
        }
      }
    }
  }
  execute(parse(source));
}
