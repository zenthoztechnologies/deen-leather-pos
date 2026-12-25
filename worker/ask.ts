import { requireUser } from './auth';
import { HttpError, json, readJson } from './http';

/*
 * Turns a question into search filters with Workers AI. Only the question goes to the model: the
 * app then finds and adds up the records itself, so no figure ever comes from the AI.
 */

const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const word = (...values: string[]) => ({ type: 'string', enum: values });
const SCHEMA = {
  type: 'object',
  properties: {
    about: word('products', 'bills', 'customers', 'suppliers', 'papers', 'expenses', 'purchases'),
    show: word('list', 'total', 'count', 'profit', 'top_products'),
    text: { type: 'string' },
    shop: word('all', 'deen', 'liberty', 'warehouse'),
    status: word('any', 'paid', 'unpaid', 'credit'),
    stock: word('any', 'low', 'out', 'in'),
    method: word('any', 'cash', 'card', 'bank_transfer', 'cheque'),
    from: { type: 'string' },
    to: { type: 'string' },
    min: { type: 'number' },
    max: { type: 'number' },
    sort: word('newest', 'oldest', 'highest', 'lowest'),
    limit: { type: 'number' },
  },
  required: ['about', 'show', 'text', 'shop', 'status', 'stock', 'method', 'from', 'to', 'sort'],
};

const instructions = (today: string, weekday: string) => `You turn a question about a leather and upholstery shop business into search filters. Reply only with JSON.
Today is ${weekday} ${today}. Weeks start on Monday.
Fields:
- about: products (stock, prices, materials), bills (sales, revenue, income), customers (people who buy, who owes us), suppliers (who we buy from, whom we owe), papers (invoices and quotations), expenses, purchases (orders placed with suppliers).
- show: list, total (add up money or stock value), count (how many), profit (profit on sales, about bills), top_products (best sellers, about bills).
- text: only names, colours, materials, numbers or phone digits to look for, in English and singular. Empty when the question names nothing. Never put words like sales, today, stock, unpaid or a shop name here.
- shop: deen (Deen Leather, Senanayake Veediya), liberty (Liberty Rexine, Katugastota), warehouse (Mawilmada), otherwise all.
- status: unpaid (not paid yet, pending), credit (on credit, owes money), paid, otherwise any.
- stock: low (running low, needs reorder), out (none left), in (available), otherwise any. Only for products.
- method: how a bill was paid, otherwise any.
- from, to: first and last day as YYYY-MM-DD, both empty when no time is given.
- min, max: amount limits in rupees, left out when none are given.
- sort: newest unless the question asks for biggest (highest), smallest (lowest) or oldest.
- limit: only when the question asks for a number of results.
Examples:
"how much did liberty rexine sell yesterday" -> {"about":"bills","show":"total","text":"","shop":"liberty","status":"any","stock":"any","method":"any","from":"<yesterday>","to":"<yesterday>","sort":"newest"}
"brown rexine running low" -> {"about":"products","show":"list","text":"brown rexine","shop":"all","status":"any","stock":"low","method":"any","from":"","to":"","sort":"newest"}
"who owes us the most" -> {"about":"customers","show":"list","text":"","shop":"all","status":"credit","stock":"any","method":"any","from":"","to":"","sort":"highest"}`;

export const ask = async (request: Request, env: Env) => {
  await requireUser(request, env);
  const { question } = await readJson(request);
  if (typeof question !== 'string' || !question.trim() || question.length > 300) throw new HttpError(400, 'Ask in one short sentence');
  const now = new Date();
  const at = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', ...options }).format(now);
  let reply: unknown;
  try {
    const result = await env.AI.run(MODEL, {
      messages: [
        { role: 'system', content: instructions(at({ year: 'numeric', month: '2-digit', day: '2-digit' }), at({ weekday: 'long' })) },
        { role: 'user', content: question.trim() },
      ],
      response_format: { type: 'json_schema', json_schema: SCHEMA },
      temperature: 0,
      max_tokens: 300,
    });
    reply = (result as { response?: unknown }).response;
    if (typeof reply === 'string') reply = JSON.parse(reply);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(JSON.stringify({ message: 'ai search failed', error }));
    // 4006: the free daily amount is used up; it starts again at midnight UTC.
    if (/4006|neurons/i.test(error)) throw new HttpError(429, "Today's free AI questions are used up. They start again at 5:30 am. Normal search still works.");
    throw new HttpError(502, 'The AI did not understand that. Try other words, or use the normal search.');
  }
  if (!reply || typeof reply !== 'object') throw new HttpError(502, 'The AI did not understand that. Try other words.');
  return json({ filters: reply });
};
