// Local development server. On Vercel the same app runs as a function from api/index.js.
import app from "./app.js";

const port = Number(process.env.PORT || 3001);

app.listen(port, "127.0.0.1", () => {
  console.log(`CatatUang server berjalan di http://127.0.0.1:${port}`);
});
