// services/api/src/worker.ts
import { httpServerHandler } from "cloudflare:node";
import "./server";

export default httpServerHandler({ port: 4000 });
