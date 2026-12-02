import { NextResponse } from "next/server";

const api = process.env.DOCUCHAT_API_URL ?? "http://127.0.0.1:8000";

export async function GET() {
  const response = await fetch(`${api}/documents`, { cache: "no-store" });
  return NextResponse.json(await response.json(), { status: response.status });
}

export async function POST(request: Request) {
  const form = await request.formData();
  const response = await fetch(`${api}/documents`, { method: "POST", body: form });
  return NextResponse.json(await response.json(), { status: response.status });
}
