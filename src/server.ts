import { createApp } from "./app.js";
import { env } from "./shared/config/env.js";

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`API rodando em http://localhost:${env.PORT}`);
});
