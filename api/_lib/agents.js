// 261217 AI 에이전트 방문 구분 (에이전트 커머스 준비)
//   요청의 User-Agent 와 서명 헤더로 "어느 AI 의 손님인지" 짧은 이름을 돌려준다. 모르면 null.
//   - 이 값은 기록(측정)에만 쓴다. 에이전트에게 다른 내용을 보여 주거나 막는 데 쓰지 않는다 (클로킹 금지)
//   - 일반 브라우저처럼 보이는 에이전트(화면을 직접 누르는 형태)는 User-Agent 로 구분되지 않는다.
//     그 경우는 utm_source=chatgpt.com 같은 유입 꼬리표나 들어온 사이트(ref_host)로만 짐작한다 (analytics.agent_daily)
//   이름은 소문자/숫자/하이픈만 (DB check 와 같음)
const RULES = [
  // [이름, User-Agent 정규식]. 앞에 있는 것이 먼저 맞는다
  ['chatgpt-user', /ChatGPT-User/i],          // ChatGPT 가 사용자 요청으로 페이지를 읽을 때
  ['chatgpt-agent', /ChatGPT[- ]Agent/i],
  ['oai-searchbot', /OAI-SearchBot/i],         // ChatGPT 검색 색인
  ['oai-adsbot', /OAI-AdsBot/i],
  ['gptbot', /GPTBot/i],                       // OpenAI 학습용 수집
  ['claude-user', /Claude-User/i],             // Claude 가 사용자 요청으로 읽을 때
  ['claude-searchbot', /Claude-SearchBot/i],
  ['claude-agent', /Claude-Agent/i],             // Claude 가 사용자 대신 화면을 조작할 때
  ['claudebot', /ClaudeBot|anthropic-ai/i],
  ['perplexity-user', /Perplexity-User/i],
  ['perplexitybot', /PerplexityBot/i],
  ['google-agent', /Google-Agent|Google-NotebookLM|GoogleAgent/i],
  ['gemini', /Gemini-Deep-Research|Google-Gemini/i],
  ['meta-agent', /meta-externalagent|meta-externalfetcher|Meta-WebIndexer/i],
  ['bingbot-copilot', /Copilot|BingPreview/i],
  ['naver-ai', /NaverBot-AI|HyperCLOVA|ClovaX/i],
  ['mistral', /MistralAI-User/i],
  ['duckassist', /DuckAssistBot/i],
  ['amazon-agent', /Amazonbot|NovaAct/i],
  ['bytespider', /Bytespider/i],
];

/** 서명 헤더(Signature-Agent, RFC 9421 Web Bot Auth)를 보내는 에이전트: 값의 호스트로 구분 */
const SIGNERS = [
  ['chatgpt-agent', /chatgpt\.com/i],
  ['claude-agent', /claude\.ai|anthropic\.com/i],
  ['perplexity-agent', /perplexity\.ai/i],
  ['google-agent', /google\.com/i],
];

/** @returns {string|null} */
export function agentOf(request) {
  const h = request && request.headers;
  if (!h) return null;
  const sig = h.get('signature-agent') || '';
  if (sig) {
    for (const [name, re] of SIGNERS) if (re.test(sig)) return name;
    return 'signed-agent';
  }
  const ua = h.get('user-agent') || '';
  if (!ua) return null;
  for (const [name, re] of RULES) if (re.test(ua)) return name;
  return null;
}

/** AI 서비스에서 링크를 눌러 들어온 경우의 들어온 사이트 (analytics 보기와 같은 목록) */
export const AI_REF_HOSTS = ['chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'www.perplexity.ai', 'claude.ai',
  'gemini.google.com', 'copilot.microsoft.com', 'clova-x.naver.com', 'cue.search.naver.com', 'meta.ai', 'www.meta.ai'];
