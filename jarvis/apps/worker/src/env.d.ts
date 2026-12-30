// Optional secrets: JARVIS runs without them and reports the matching feature as not configured.
interface Env {
  OPENAI_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
