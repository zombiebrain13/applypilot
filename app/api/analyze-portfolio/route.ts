import { NextRequest, NextResponse } from "next/server";
import { analyzePortfolioContent, buildMockPortfolioResponse, mapPortfolioResponseToProfile } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { allowOpenAIMockFallback, hasOpenAIKeyConfigured } from "@/lib/openai";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { fetchSafeExternalUrl, UnsafeUrlError } from "@/lib/security/url-safety";
import { saveProfile } from "@/lib/store";

const ALLOWED_ANALYZE_PORTFOLIO_FIELDS = ["portfolioUrl"] as const;

function stripHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function extractPortfolioText(html: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const headingMatches = Array.from(html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi))
    .map((match) => stripHtml(match[1]))
    .filter(Boolean)
    .slice(0, 12);
  const paragraphMatches = Array.from(html.matchAll(/<(p|li)[^>]*>([\s\S]*?)<\/(p|li)>/gi))
    .map((match) => stripHtml(match[2]))
    .filter((value) => value.length > 30)
    .slice(0, 24);

  return [titleMatch ? stripHtml(titleMatch[1]) : "", ...headingMatches, ...paragraphMatches]
    .filter(Boolean)
    .join("\n")
    .slice(0, 8000);
}

export async function POST(request: NextRequest) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "analyze-portfolio",
      ...RATE_LIMITS.portfolioAnalysis
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_ANALYZE_PORTFOLIO_FIELDS);
    const portfolioUrl = String(body.portfolioUrl || "").trim();

    if (!portfolioUrl) {
      return NextResponse.json({ error: "Portfolio URL is required." }, { status: 400 });
    }

    let extractedText = "";

    try {
      const response = await fetchSafeExternalUrl(portfolioUrl, {
        headers: {
          "User-Agent": "ApplyPilot/1.0 (+portfolio analysis)"
        },
        signal: AbortSignal.timeout(12000),
        cache: "no-store"
      });

      if (response.ok) {
        const html = await response.text();
        extractedText = extractPortfolioText(html);
      }
    } catch (error) {
      if (error instanceof UnsafeUrlError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }

      extractedText = "";
    }

    const hasKey = hasOpenAIKeyConfigured();

    console.log("[/api/analyze-portfolio] Portfolio text extracted", {
      openAiConfigured: hasKey,
      portfolioUrl,
      extractedTextLength: extractedText.length
    });

    if (!hasKey) {
      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: "OPENAI_API_KEY is required for portfolio analysis." }, { status: 503 });
      }

      console.log("[/api/analyze-portfolio] No OpenAI key configured. Returning mock analysis.");
      const analysis = buildMockPortfolioResponse(portfolioUrl, extractedText);
      await saveProfile(portfolioUrl, mapPortfolioResponseToProfile(portfolioUrl, analysis), user || undefined);
      return NextResponse.json(analysis);
    }

    let analysis;

    try {
      analysis = await analyzePortfolioContent(portfolioUrl, extractedText);
    } catch (error) {
      const message = error instanceof Error ? error.message : "OpenAI request failed.";
      console.error("[/api/analyze-portfolio] OpenAI analysis failed", error);

      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: message }, { status: 502 });
      }

      const fallback = buildMockPortfolioResponse(portfolioUrl, extractedText);
      await saveProfile(portfolioUrl, mapPortfolioResponseToProfile(portfolioUrl, fallback), user || undefined);
      return NextResponse.json(fallback, {
        headers: {
          "X-ApplyPilot-Fallback": "openai-error",
          "X-ApplyPilot-Fallback-Reason": message.slice(0, 180)
        }
      });
    }

    await saveProfile(portfolioUrl, mapPortfolioResponseToProfile(portfolioUrl, analysis), user || undefined);

    return NextResponse.json(analysis);
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[/api/analyze-portfolio] Unexpected failure", error);
    return NextResponse.json({ error: "Unable to analyze portfolio right now." }, { status: 500 });
  }
}
