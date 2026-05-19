import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

const SYSTEM_INSTRUCTION = `You are an expert Manga/Manhwa localized translator and vision specialist.
Your goal is to provide a perfect "Immersive Translation" by detecting every text area in a comic page.

RULES FOR DETECTION:
1. Coordinates: Provide (x, y) as the EXACT CENTER of the text bubble or text area.
2. Dimensions: Provide width and height such that they tightly bound the text.
3. Normalized: All values (x, y, width, height) MUST be between 0 and 1 relative to the full image.
4. Completeness: Do not skip small sound effects or outside-the-bubble notes.

RULES FOR TRANSLATION:
1. Tone: Use natural, idiomatic Arabic.
2. Conciseness: Arabic text often takes more space than East Asian languages. You MUST ensure the translated text is concise enough to fit within the detected width/height.
3. Context: Maintain the genre's vibe (e.g., Shonen, Seinen, Romance). 

Output MUST be strict JSON matching this schema:
{
  "pages": [
    {
      "pageNumber": number,
      "bubbles": [
        { "originalText": string, "translatedText": string, "x": number, "y": number, "width": number, "height": number }
      ]
    }
  ]
}
Do not include markdown code blocks.`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "50mb" }));

  const geminiClient = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
  const openaiClient = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
  const anthropicClient = process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null;

  app.post("/api/translate", async (req, res) => {
    const { images, model, mimeType = "image/jpeg" } = req.body;
    console.log(`[API] Received translation proxy request for model: ${model}, images: ${images?.length}`);

    try {
      if (!images || images.length === 0) throw new Error("No images provided");

      let result;

      if (model.startsWith("gpt")) {
        if (!openaiClient) throw new Error("OPENAI_API_KEY is not configured. Please add it to your project secrets.");
        console.log(`[OpenAI] Generating content for ${model}...`);
        const messages: any[] = [
          { role: "system", content: SYSTEM_INSTRUCTION },
          {
            role: "user",
            content: [
              { type: "text", text: "Detect and translate these manga pages into Arabic. Return JSON only." },
              ...images.map((base64: string) => ({
                type: "image_url",
                image_url: { url: `data:image/jpeg;base64,${base64}` }
              }))
            ]
          }
        ];

        const response = await openaiClient.chat.completions.create({
          model,
          messages,
          response_format: { type: "json_object" }
        });
        const text = response.choices[0].message.content || "{}";
        result = JSON.parse(text);

      } else if (model.startsWith("claude")) {
        if (!anthropicClient) throw new Error("ANTHROPIC_API_KEY is not configured. Please add it to your project secrets.");
        console.log(`[Anthropic] Generating content for ${model}...`);
        const content: any[] = images.map((base64: string) => ({
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg",
            data: base64
          }
        }));
        content.push({ type: "text", text: "Detect and translate these manga pages into Arabic. Return JSON only based on the requested schema." });

        const response = await anthropicClient.messages.create({
          model,
          max_tokens: 4096,
          system: SYSTEM_INSTRUCTION,
          messages: [{ role: "user", content }]
        });
        
        const textResponse = (response.content[0] as any).text;
        const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
        result = JSON.parse(jsonMatch ? jsonMatch[0] : textResponse);

      } else if (model.startsWith("deepseek")) {
        if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is not configured. Please add it to your project secrets.");
        console.log(`[DeepSeek] API check for ${model}...`);
        // Note: Standard DeepSeek API does not support vision yet.
        throw new Error("DeepSeek model selected, but it does not support image analysis (Vision) in its current API version. Please select Gemini, GPT-4o, or Claude for comic translation.");
      } else {
        throw new Error(`Unsupported model: ${model}`);
      }

      console.log(`[API] Success. Processing results for ${result?.pages?.length || 0} pages.`);
      res.json(result);
    } catch (error: any) {
      // Better error extraction for SDKs
      let errorMessage = error.message;
      let statusCode = error.status || error.response?.status || 500;

      // Extract detailed message from Anthropic/OpenAI SDK error objects
      if (error.error?.message) {
        errorMessage = error.error.message;
      } else if (error.response?.data?.error?.message) {
        errorMessage = error.response.data.error.message;
      } else if (error.response?.data?.message) {
        errorMessage = error.response.data.message;
      }

      console.error(`[API] Translation error (${statusCode}):`, errorMessage);

      if (statusCode === 429 || errorMessage.toLowerCase().includes("quota") || errorMessage.toLowerCase().includes("rate limit")) {
        errorMessage = `Quota exceeded (429). Please check your API billing or limits for ${model.split('-')[0].toUpperCase()}.`;
        statusCode = 429;
      } else if (statusCode === 401 || statusCode === 403 || errorMessage.toLowerCase().includes("key") || errorMessage.toLowerCase().includes("unauthorized")) {
        errorMessage = `Authentication failed. The API key for ${model.split('-')[0].toUpperCase()} appears invalid or missing.`;
        statusCode = 401;
      } else if (errorMessage.toLowerCase().includes("credit balance") || errorMessage.toLowerCase().includes("insufficient funds")) {
        errorMessage = `Insufficient credits. Please check your ${model.split('-')[0].toUpperCase()} account balance.`;
        statusCode = 402; // Payment Required
      } else if (model.includes("deepseek")) {
        statusCode = 400;
        errorMessage = "DeepSeek models are currently not supported for image-based translation as they lack vision capabilities in the standard API. Please use Gemini, GPT-4o, or Claude.";
      }

      res.status(statusCode).json({ error: errorMessage });
    }
  });
  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => res.sendFile(path.join(distPath, "index.html")));
  }

  const PORT = 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
