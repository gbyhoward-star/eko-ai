// Cloudflare Workers 進入點
import { handle } from './handler.mjs';
export default { fetch: (req, env) => handle(req, env) };
