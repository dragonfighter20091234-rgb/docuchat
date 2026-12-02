import { NextResponse } from "next/server";

const api = process.env.DOCUCHAT_API_URL ?? "http://127.0.0.1:8000";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const response = await fetch(`${api}/documents/${id}`, { method: "DELETE" });
  return new NextResponse(null, { status: response.status });
}
