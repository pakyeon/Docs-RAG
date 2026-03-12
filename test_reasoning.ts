import { ChatOpenAI } from '@langchain/openai';
import { config } from 'dotenv';
config();

async function testReasoning() {
  const llm = new ChatOpenAI({
    model: 'gpt-5-mini',
    streaming: true,
    maxCompletionTokens: 1000,
    useResponsesApi: true,
    reasoning_effort: 'high',
  });

  console.log("Starting stream...");
  try {
    const stream = await llm.stream("What is the square root of 529? Think step by step.");
    
    for await (const chunk of stream) {
      console.log("----- CHUNK -----");
      console.dir(chunk.content, { depth: null });
      if (chunk.additional_kwargs) {
         console.dir(chunk.additional_kwargs, { depth: null });
      }
    }
  } catch (e) {
    console.error("Error:", e);
  }
}

testReasoning();
