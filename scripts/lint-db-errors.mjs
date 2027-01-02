// Lint rule: Supabase returns errors instead of throwing them, so every call must have its
// `error` read where it is awaited, or be returned to a caller that reads it.
const MESSAGE = 'Use `const { data, error } = await …` and tell the user when it fails.';

/** client.from(…), client.rpc(…) and client.storage.from(…), but not Array.from(…). */
function startsDbCall({ callee }) {
  return (
    callee.type === 'MemberExpression' &&
    /^(from|rpc)$/.test(callee.property.name) &&
    !(callee.object.type === 'Identifier' && /^[A-Z]/.test(callee.object.name))
  );
}

/** The whole chain a call starts: `db.from('x')` in `db.from('x').select().eq('a', 1)`. */
function wholeChain(call) {
  let node = call;
  const methods = [];
  while (node.parent.type === 'MemberExpression' && node.parent.object === node) {
    const next = node.parent.parent;
    if (next.type !== 'CallExpression' || next.callee !== node.parent) break;
    methods.push(node.parent.property.name);
    node = next;
  }
  return { node, methods };
}

const readsError = (target) =>
  target.type === 'ObjectPattern' && target.properties.some((p) => p.type === 'Property' && p.key.name === 'error');

/** The parent, looking through type casts and `?.`. */
function realParent({ parent }) {
  return /^(TSAsExpression|TSNonNullExpression|ChainExpression)$/.test(parent.type) ? realParent(parent) : parent;
}

const isDiscarded = (parent) => ['ExpressionStatement', 'UnaryExpression'].includes(parent.type);

/** Whether the call is one of several in `await Promise.all(…)` and the results are thrown away. */
function isDiscardedGroup(node) {
  let group = node.parent;
  while (/^(ArrayExpression|ArrowFunctionExpression|CallExpression)$/.test(group.type)) {
    if (group.type === 'CallExpression' && group.callee.object?.name === 'Promise') {
      const parent = realParent(group);
      return isDiscarded(parent.type === 'AwaitExpression' ? parent.parent : parent);
    }
    group = group.parent;
  }
  return false;
}

const isStored = (parent) => ['VariableDeclarator', 'AssignmentExpression'].includes(parent.type);

function dropsError(node) {
  const parent = realParent(node);
  if (isStored(parent)) return true; // kept for later, where this rule cannot follow it
  if (parent.type !== 'AwaitExpression') return isDiscarded(parent) || isDiscardedGroup(node);
  const user = realParent(parent);
  if (user.type === 'VariableDeclarator') return !readsError(user.id);
  if (user.type === 'AssignmentExpression') return !readsError(user.left);
  if (user.type === 'MemberExpression') return user.property.name !== 'error';
  return isDiscarded(user);
}

export const readDbError = {
  create(context) {
    return {
      CallExpression(call) {
        if (!startsDbCall(call)) return;
        const { node, methods } = wholeChain(call);
        if (methods.includes('then') || dropsError(node)) context.report({ node, message: MESSAGE });
      },
    };
  },
};
