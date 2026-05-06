import { GoogleGenAI, Type } from "@google/genai";
import { AIReportAnalysis } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export async function analyzeReport(text: string, mediaBase64?: string, mimeType?: string): Promise<AIReportAnalysis> {
  const model = "gemini-3-flash-preview";
  
  const prompt = `Analyze the following citizen report and media. 
  Create a formal description of the issue in Indonesian.
  Determine the urgency level (Low, Medium, High) based on potential danger or public impact.
  Provide a brief recommended action for the citizen (e.g., "Keep monitoring", "Avoid the area", "Immediately contact authorities").
  
  User Report: "${text}"`;

  const parts: any[] = [{ text: prompt }];
  
  if (mediaBase64 && mimeType) {
    parts.push({
      inlineData: {
        data: mediaBase64,
        mimeType: mimeType
      }
    });
  }

  const response = await ai.models.generateContent({
    model,
    contents: { parts },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          formalDescription: { type: Type.STRING, description: "Formal report description in Indonesian" },
          urgency: { type: Type.STRING, enum: ["Low", "Medium", "High"] },
          recommendedAction: { type: Type.STRING, description: "Action advice for the reporter in Indonesian" }
        },
        required: ["formalDescription", "urgency", "recommendedAction"]
      }
    }
  });

  const textOutput = response.text;
  if (!textOutput) throw new Error("AI failed to analyze the report.");
  
  return JSON.parse(textOutput) as AIReportAnalysis;
}
