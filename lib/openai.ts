import OpenAI from "openai";
import { isConfiguredEnvValue } from "@/lib/env";

export function hasOpenAIKeyConfigured() {
  return isConfiguredEnvValue(process.env.OPENAI_API_KEY);
}

export function allowOpenAIMockFallback() {
  return process.env.NODE_ENV !== "production";
}

export function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!isConfiguredEnvValue(apiKey)) {
    return null;
  }

  return new OpenAI({ apiKey });
}
