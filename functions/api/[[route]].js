// Cloudflare Pages Function: serves /api/* with the same handler as the local server.
import { handleApi } from "../../lib/proxy.mjs";
export const onRequest = ({ request, env }) => handleApi(request, env);
