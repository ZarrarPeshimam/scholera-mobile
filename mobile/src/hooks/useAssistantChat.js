import { useAssistantChatContext } from './AssistantChatProvider';

// Chat state for Ask Class: { messages, isSending, send, retry, clear, markActionOpened }.
// The conversation itself lives in AssistantChatProvider (see utils/chatSession.js for the rules).
export function useAssistantChat() {
  return useAssistantChatContext();
}
