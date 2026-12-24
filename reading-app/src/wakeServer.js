const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

export async function wakeServer() {
  for (let i = 0; i < 18; i++) {
    try {
      const res = await fetch(`${API_URL}/health`);
      if (res.ok) return;
    } catch {
      // still waking up, try again
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error("Server is not responding. Please try again.");
}