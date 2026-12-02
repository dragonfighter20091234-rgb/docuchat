import { NextResponse } from "next/server";

const api = process.env.DOCUCHAT_API_URL ?? "http://127.0.0.1:8000";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const response = await fetch(`${api}/documents/${id}/chat`, {
    method: "POST", headers: { "content-type": "application/json" }, body: await request.text(),
  });
  return NextResponse.json(await response.json(), { status: response.status });
}
