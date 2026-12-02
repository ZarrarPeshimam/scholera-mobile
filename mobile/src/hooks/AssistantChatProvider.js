import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { postAssistantChat } from '../services/api';
import { createChatSession } from '../utils/chatSession';
import { useCourse } from './CourseProvider';

const AssistantChatContext = createContext(null);

// Owns the Ask Class conversation for the whole app (like CourseProvider owns the course), so it
// survives leaving the Ask Class tab or opening a student. It is in memory only: an app restart
// starts a fresh chat.
export function AssistantChatProvider({ children }) {
  const { course, assessmentsById } = useCourse();
  const knownIdsRef = useRef(undefined);
  knownIdsRef.current = course ? Object.keys(assessmentsById) : undefined;

  const [session] = useState(() => createChatSession({ postChat: postAssistantChat, getKnownAssessmentIds: () => knownIdsRef.current }));
  const snapshot = useSyncExternalStore(session.subscribe, session.getState);
  useEffect(() => () => session.dispose(), [session]);

  const value = useMemo(
    () => ({
      messages: snapshot.messages,
      isSending: snapshot.isSending,
      send: session.send,
      retry: session.retry,
      clear: session.clear,
      markActionOpened: session.markActionOpened,
    }),
    [snapshot, session],
  );

  return <AssistantChatContext.Provider value={value}>{children}</AssistantChatContext.Provider>;
}

export function useAssistantChatContext() {
  const value = useContext(AssistantChatContext);
  if (!value) throw new Error('useAssistantChat must be used inside <AssistantChatProvider>');
  return value;
}
