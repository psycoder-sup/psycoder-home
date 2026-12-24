import type { BlaaaLanguage } from './blaaa-copy';

export const storyLanguages = ['en', 'ko'] as const;

type Lines = readonly [string, string?];
type Story = {
  headlines: readonly [Lines, Lines, Lines, Lines, Lines, Lines, Lines, Lines];
  examples: readonly { label: string; lines: Lines }[];
  dictionary: readonly [string, string, string];
  privacySummary: string;
  compatibility: Lines;
  skip: string;
  next: string;
  previous: string;
  correction: readonly [string, string];
};

export const storyCopy = {
  en: {
    headlines: [
      ['Beautifully simple', 'dictation.'],
      ['Seven dots move', 'with your voice.'],
      ['Your words', 'come into focus.'],
      ['Hold Option and speak.', 'Release to insert.'],
      ['From long prompts', 'to quick replies.'],
      ['Save how you say', 'and spell each name.'],
      ['Apple and Nano both', 'transcribe on your Mac.'],
      ['Just speak.'],
    ],
    examples: [
      { label: 'Prompt', lines: ['Pull out the decisions', 'and group tasks by owner.'] },
      { label: 'Message', lines: ['I’ll be there in five!'] },
      { label: 'Email', lines: ['I’ve attached the draft', 'for your review.'] },
      { label: 'Note', lines: ['Get film developed', 'this weekend'] },
    ],
    dictionary: ['User Dictionary', 'blah', 'Blaaa'],
    privacySummary: 'Model downloads and update checks use the internet. If you connect your iPhone, it sends the final text to your Mac over your local network.',
    compatibility: ['Mac with Apple silicon', 'macOS 27.0 or later'],
    skip: 'Skip to download',
    next: 'Next example',
    previous: 'Previous example',
    correction: ['decisions', 'decision'],
  },
  ko: {
    headlines: [
      ['말하는 것만큼', '자연스러운 음성 입력.'],
      ['목소리를 따라', '일곱 점이 움직입니다.'],
      ['말한 단어가 하나씩', '또렷해집니다.'],
      ['Option을 누르고 말하세요.', '놓으면 입력됩니다.'],
      ['긴 프롬프트부터', '짧은 답장까지.'],
      ['자주 쓰는 이름,', '내 발음과 표기로.'],
      ['Apple도 Nano도', 'Mac에서 음성을 인식합니다.'],
      ['이제, 말해 보세요.'],
    ],
    examples: [
      { label: '프롬프트', lines: ['회의록에서 결정 사항을 뽑고', '담당자별로 할 일을 정리해 줘.'] },
      { label: '메시지', lines: ['5분 뒤에 도착해!'] },
      { label: '메일', lines: ['검토하실 수 있도록', '초안을 첨부했습니다.'] },
      { label: '메모', lines: ['주말에 필름 현상하기'] },
    ],
    dictionary: ['사용자 사전', '블라', 'Blaaa'],
    privacySummary: '모델 다운로드와 업데이트 확인에는 인터넷을 사용합니다. iPhone을 연결하면 최종 텍스트가 로컬 네트워크로 Mac에 전송됩니다.',
    compatibility: ['Apple silicon 탑재 Mac', 'macOS 27.0 이상'],
    skip: '다운로드로 건너뛰기',
    next: '다음 예시',
    previous: '이전 예시',
    correction: ['사항을', '사항이'],
  },
} satisfies Record<BlaaaLanguage, Story>;

export const chapterNames = ['intro', 'voice', 'focus', 'release', 'examples', 'dictionary', 'engines', 'download'] as const;
