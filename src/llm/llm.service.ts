import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface OpenRouterMessage {
  role: string;
  content: string;
}

interface OpenRouterResponse {
  choices: Array<{
    message: {
      content: string;
    };
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private apiKey: string | undefined;
  private modelName: string;
  private apiBaseUrl = 'https://openrouter.ai/api/v1';
  private appUrl: string;

  constructor(private configService: ConfigService) {
    this.apiKey = this.configService.get('OPENROUTER_API_KEY');
    this.appUrl = this.configService.get('APP_URL', 'http://localhost:3000');
    
    if (!this.apiKey) {
      this.logger.warn('⚠️ OPENROUTER_API_KEY não configurada');
      return;
    }

    this.modelName = this.configService.get(
      'OPENROUTER_MODEL',
      'google/gemma-3-27b-it:free',
    );
    
    this.logger.log(`🤖 OpenRouter configurado: ${this.modelName}`);
  }

  async generateResponse(
    extractedText: string,
    conversationHistory: Message[],
    newQuestion: string,
  ): Promise<string> {
    try {
      const systemPrompt = this.buildSystemPrompt(extractedText);
      const messages = this.buildMessages(
        systemPrompt,
        conversationHistory,
        newQuestion,
      );

      this.logger.log(
        `💬 Gerando resposta para: "${newQuestion.substring(0, 50)}..."`,
      );

      const data = await this.callOpenRouter(messages, {
        temperature: 0.7,
        max_tokens: 2000,
      });

      const answer = data.choices[0]?.message?.content || '';

      if (data.usage) {
        this.logger.log(
          `✅ Resposta gerada (${data.usage.total_tokens} tokens)`,
        );
      }

      return answer.trim();
    } catch (error) {
      this.logger.error('❌ Erro ao gerar resposta:', error);
      throw error;
    }
  }

  async summarizeDocument(extractedText: string): Promise<string> {
    try {
      const prompt = `Você é um assistente que cria resumos concisos de documentos fiscais.

Resuma este documento em 3-4 linhas destacando as informações principais:

${extractedText}

Foque em: valor total, fornecedor, data e produtos principais.`;

      const messages: OpenRouterMessage[] = [
        {
          role: 'user',
          content: prompt,
        },
      ];

      this.logger.log('📄 Resumindo documento...');

      const data = await this.callOpenRouter(messages, {
        temperature: 0.5,
        max_tokens: 300,
      });

      const summary = data.choices[0]?.message?.content || '';
      
      this.logger.log('✅ Resumo gerado com sucesso');
      
      return summary.trim();
    } catch (error) {
      this.logger.error('❌ Erro ao resumir documento:', error);
      throw error;
    }
  }

  private async callOpenRouter(
    messages: OpenRouterMessage[],
    options: {
      temperature?: number;
      max_tokens?: number;
    } = {},
  ): Promise<OpenRouterResponse> {
    const response = await fetch(`${this.apiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        'HTTP-Referer': this.appUrl,
        'X-Title': 'Paggo OCR - Document Analysis Service',
      },
      body: JSON.stringify({
        model: this.modelName,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.max_tokens ?? 2000,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      this.logger.error('OpenRouter API Error:', errorData);
      
      throw new Error(
        `OpenRouter API Error (${response.status}): ${JSON.stringify(errorData)}`,
      );
    }

    return response.json();
  }

  private buildMessages(
    systemPrompt: string,
    history: Message[],
    newQuestion: string,
  ): OpenRouterMessage[] {
    const messages: OpenRouterMessage[] = [];

    // System prompt
    messages.push({
      role: 'system',
      content: systemPrompt,
    });

    // Histórico (apenas últimas 10 mensagens para economizar tokens)
    // const recentHistory = history.slice(-10);
    // for (const msg of recentHistory) {
    //   messages.push({
    //     role: msg.role,
    //     content: msg.content,
    //   });
    // }

    messages.push({
      role: 'user',
      content: newQuestion,
    });

    return messages;
  }

  private buildSystemPrompt(extractedText: string): string {
    return `Você é um assistente especializado em analisar notas fiscais e documentos.

TEXTO EXTRAÍDO DO DOCUMENTO:
---
${extractedText}
---

INSTRUÇÕES:
- Responda perguntas sobre o documento acima
- Seja preciso e cite informações específicas do texto
- Se não encontrar a informação, diga claramente "Não encontrei essa informação no documento"
- Formate valores monetários adequadamente (R$ 1.234,56)
- Seja conciso mas completo
- Use português brasileiro
- Para datas, use formato DD/MM/AAAA
- Se houver erros de OCR, tente interpretar o contexto

EXEMPLOS DE PERGUNTAS:
- Qual o valor total da nota?
- Quem é o fornecedor?
- Quais produtos estão listados?
- Qual a data de emissão?
- Há algum desconto aplicado?
- Qual o número da nota fiscal?`;
  }

  /**
   * Verifica se o serviço está configurado corretamente
   */
  isConfigured(): boolean {
    return !!this.apiKey;
  }

  /**
   * Retorna informações sobre o modelo configurado
   */
  getModelInfo() {
    return {
      provider: 'OpenRouter',
      model: this.modelName,
      configured: this.isConfigured(),
    };
  }
}