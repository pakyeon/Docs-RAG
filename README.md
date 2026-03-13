# Docs RAG — Chrome Extension

<div align="center">
  <img src="../logo.png" alt="Docs RAG Logo" width="200" />
</div>

<p align="center">
  <a href="https://github.com/yourusername/docs-rag-extension"><img src="https://img.shields.io/badge/version-v1.0.0-brightgreen" alt="Version"></a> · RAG chatbot for framework documentation — index any docs site and ask questions with AI
</p>

프레임워크/라이브러리 공식 문서 사이트를 크롤링하여 로컬 벡터 DB에 인덱싱한 뒤, LLM 기반 RAG로 질문-응답하는 Chrome 확장 프로그램입니다.

<div align="center">
  <img src="./description_01.png" alt="Docs RAG Screenshot" width="700" />
</div>

---

## ✨ 주요 기능

| 기능 | 설명 |
|------|------|
| **LLM 범위 분석** | 사이트의 nav/sidebar 링크를 분석 → LLM이 문서 vs 비문서 경로를 자동 분류 |
| **사용자 범위 확인** | 체크박스 UI로 크롤링 범위를 확인/수정한 뒤 인덱싱 시작 |
| **하이브리드 크롤링** | Sitemap + BFS 조합, 속도 제한 및 중복 제거 |
| **로컬 벡터 검색** | Orama DB + OpenAI Embeddings (`text-embedding-3-small`) |
| **스트리밍 RAG 채팅** | `gpt-5-mini` 기반 스트리밍 답변 + 출처 인용 |
| **100% 로컬 저장** | 모든 데이터가 `chrome.storage.local` / IndexedDB에 저장 |

---

## 🏗️ 아키텍처

```
┌─────────────────────────────────────────────────┐
│  Side Panel (React 19)                          │
│  ┌──────────┬──────────┬──────────┐             │
│  │ Indexes  │   Chat   │ Settings │  ← 3 tabs   │
│  └──────────┴──────────┴──────────┘             │
│    IndexManager  ChatPanel  SettingsPanel        │
└──────────────────┬──────────────────────────────┘
                   │ chrome.runtime.sendMessage
┌──────────────────▼──────────────────────────────┐
│  Background Service Worker                       │
│  ┌─────────┐  ┌──────────┐  ┌──────────────┐   │
│  │ Crawler │→ │ Chunker  │→ │  Embeddings  │   │
│  │ url-col │  │ markdown │  │  OpenAI API  │   │
│  │ scope-  │  │ splitter │  │  text-emb-3  │   │
│  │ content │  └──────────┘  └──────────────┘   │
│  └─────────┘                                    │
│  ┌──────────────┐  ┌───────────────────────┐   │
│  │ Orama Store  │  │   RAG Chain           │   │
│  │ (Vector DB)  │  │ LangChain + gpt-5-    │   │
│  │ local search │  │ mini streaming        │   │
│  └──────────────┘  └───────────────────────┘   │
└──────────────────────────────────────────────────┘
         ↕ (API 호출, 사용자 API 키)
┌──────────────────────────────────────────────────┐
│  OpenAI API                                      │
│  - text-embedding-3-small (임베딩)               │
│  - gpt-5-mini (질답)                             │
└──────────────────────────────────────────────────┘
```

---

## 📂 프로젝트 구조

```
src/
├── background/
│   └── index.ts              # Service worker: 메시지 라우터 + 인덱싱 파이프라인
├── content/
│   └── index.ts              # Content script (현재 최소 구현, DOM 추출 향후 예정)
├── lib/
│   ├── crawler/
│   │   ├── url-collector.ts   # Sitemap + BFS 크롤러, includePaths 필터
│   │   ├── content-extractor.ts # HTML → 텍스트 추출 (Regex 기반)
│   │   └── scope-analyzer.ts  # LLM 기반 크롤링 범위 분석
│   ├── chunking/
│   │   └── chunker.ts         # Markdown-aware 문서 분할 (H2 구조 기반)
│   ├── embeddings/
│   │   └── openai-embeddings.ts # text-embedding-3-small 배치 처리 + 재시도
│   ├── vector-store/
│   │   └── orama-store.ts     # Orama DB 래퍼 (저장/검색/복원)
│   ├── rag/
│   │   ├── chain.ts           # LangChain RAG 체인 (gpt-5-mini)
│   │   └── prompts.ts         # 시스템/사용자 프롬프트 템플릿
│   ├── messaging/
│   │   └── messages.ts        # chrome.runtime 메시지 유틸
│   └── storage/
│       └── settings.ts        # 사용자 설정 관리
├── sidepanel/
│   ├── components/
│   │   ├── IndexManager.tsx   # 인덱스 관리 (분석 → 범위확인 → 인덱싱)
│   │   ├── ChatPanel.tsx      # RAG 채팅 UI (useChat 훅)
│   │   ├── ChatMessage.tsx    # 개별 메시지 렌더링
│   │   └── SettingsPanel.tsx  # API Key 설정
│   ├── hooks/
│   │   └── useChat.ts         # 채팅 상태 관리 + 스트리밍 수신
│   └── main.tsx               # Side Panel 엔트리
└── types/
    └── index.ts               # 전체 타입 정의
```

---

## 🛠️ 기술 스택

| 카테고리 | 기술 | 버전 |
|----------|------|------|
| **프레임워크** | React | 19.2 |
| **빌드** | Vite + CRXJS | 7.3 |
| **언어** | TypeScript | 5.9 |
| **벡터 DB** | Orama | 3.1 |
| **LLM** | OpenAI gpt-5-mini | via LangChain |
| **임베딩** | text-embedding-3-small | 1536 dim |
| **LLM 프레임워크** | LangChain.js | @langchain/openai 1.2 |
| **매니페스트** | Chrome Extension MV3 | — |

---

## 🚀 설치 및 실행

### 요구사항
- Node.js 18+
- OpenAI API Key

### 빌드

```bash
cd docs-rag-extension
npm install
npm run build
```

### Chrome에 로드

1. `chrome://extensions` 접속
2. **개발자 모드** 활성화
3. **압축 해제된 확장 프로그램 로드** → `dist/` 폴더 선택
4. Side Panel에서 **Settings** 탭 → OpenAI API Key 입력

### 사용법

1. **Indexes 탭** → URL 입력 (예: `https://mermaid.js.org`)
2. **Analyze Site** 클릭 → LLM이 크롤링 범위 제안
3. 체크박스로 범위 확인 → **Start Indexing**
4. **Chat 탭** → 인덱스 선택 → 질문 입력

---

## 📋 현재 진행 상황

### Phase 1 (1차 MVP — 로컬 단일 docs RAG)

> 목표: 단일 프레임워크 docs를 기반으로 하는 RAG 챗봇을 브라우저 확장으로 제공

#### ✅ 완료 (v0.2.10 기준)

- [x] Sitemap + BFS 하이브리드 크롤러
- [x] Regex 기반 콘텐츠 추출 (\`content-extractor.ts\`)
- [x] H2 구조 기반 Markdown-aware 청킹
- [x] OpenAI 임베딩 (배치 처리 + exponential backoff 재시도)
- [x] Orama 벡터 DB 통합 (IndexedDB 영속 저장)
- [x] LangChain RAG 체인 (gpt-5-mini, 스트리밍)
- [x] Side Panel UI (3탭: Indexes / Chat / Settings)
- [x] LLM 기반 크롤링 범위 분석 + 사용자 확인 UI
- [x] Chat 스트리밍 응답 처리 (\`useChat\` 훅)

### Phase 2 & 2.5 (복수 docs 동시 질의 및 Agentic RAG)

> 목표: 복수 인덱스 질의, Agentic RAG 검색 증강, 그리고 전반적인 UI/UX 고도화

#### ✅ 완료 (v0.4.2 기준)

- [x] **Docs Index Selection UI:** 인덱스 다중 선택 (멀티 체크박스) 기능 구현
- [x] **병렬 검색 지원:** 여러 인덱스를 동시 검색하여 결과 병합 (Orama Vector)
- [x] **Source Tags 표시:** 출처 링크 옆에 소스 태그(\`[Supabase]\`, \`[React]\` 등) 시각화
- [x] **Agentic RAG Pipeline:** 문서 계층청킹(H2 Context / H3 Search), ParentStore 연동, BM25 포함 Orama Hybrid Search 및 WRRF, gpt-5-nano 쿼리 분해 로직 적용
- [x] **Crawler UI 개선:** 평면 리스트형 범위를 \`<ScopeTreeView />\` 계층형 폴더 구조로 업그레이드 및 메타 설명 추출
- [x] **UI/UX Overhaul:** 이모지 아이콘을 SVG 아이콘 시스템으로 마이그레이션 (`lucide` 스타일), 글래스모피즘(glassmorphism)이 반영된 UI, IBM Plex Sans 폰트 도입

---

## ⚠️ 알려진 문제점

- **현재 특이사항 없음**: Phase 2.5 (Agentic RAG) 및 Phase 3 (로컬 지식베이스 Export/Import) 기능이 모두 성공적으로 구현 및 검증되었습니다.

---

## 🗺️ 로드맵 (PRD 기준)

### ✅ v1.1 (Phase 1 완성) — RAG 품질 개선 1차 (v0.2.7~v0.2.10 완료)

| 영역 | 개선 내용 | 상태 |
|------|-----------|------|
| **콘텐츠 추출** | Content Script DOM 기반 추출로 전환 (TurndownService 사용) | ✅ 완료 |
| **청킹** | Markdown(`##`, `###`) 구조 기반 청킹 및 코드 블록 보존 | ✅ 완료 |
| **청킹 / 검색** | 중복 페이지 Hashing 체크 및 Vector Embedding 메타데이터(Title, Section) 추가 | ✅ 완료 |
| **Citation** | sourceUrl 매핑 정확도 개선 및 빈 URL 방지 프롬프트 | ✅ 완료 |

### v1.2 — RAG 품질 개선 2차

> Phase 1 출시 후 2개월 목표

| 영역 | 개선 내용 |
|------|-----------|
| **청킹** | H3 단위 Small Chunk (검색용) + H2 Parent Chunk (문맥용) |
| **검색** | Parent Document Retrieval (Small-to-Big: 정밀 검색 → 상위 문맥 확장) |

### v1.3 — RAG 품질 개선 3차

> Phase 1 출시 후 3개월 목표

| 영역 | 개선 내용 |
|------|-----------|
| **청킹** | breadcrumb 메타데이터 추가 |
| **검색** | Multi-Query 병렬 검색 (질문 분해/재구성 → 병렬 검색 → 결과 병합) |

### Phase 2 — 복수 docs 동시 질의

- 복수 docs 인덱스 선택 + cross-doc 검색
- Quick Presets (자주 쓰는 조합 저장)
- 출처별 태그 표시
- Google OAuth 로그인 도입

### ✅ Phase 3 — Knowledge Base Export (v0.5.0 완료)

- 인덱스 내보내기/가져오기 (`.docsrag.json` 로컬 파일 기반)
- 사용자 데스크톱 환경 내 완전한 오프라인 지식베이스 공유
- 다크/라이트 모드 듀얼 테마 지원 (`[data-theme]`)

### Phase 4+ — Knowledge Base 공유 + Docs 마켓 (보류)

> 향후 사용자 증가 및 수요 검증 시 진행 예정

- Docs 마켓 (커뮤니티 인덱스 공유/다운로드)
- 공개/비공개/링크 공유 옵션 (만료일 설정 포함)
- 인기 프레임워크 프리빌트 인덱스 중앙 호스팅

> 상세 내용은 [PRD v3.0](../PRD-docs-rag-v3-en.md) 참조

---

## 📝 버전 히스토리

| 버전 | 날짜 | 주요 변경 |
|------|------|-----------|
| v1.0.0 | 2026-03-13 | **Chrome Web Store 공개 배포** — 레거시 코드 정리, 안정화 |
| v0.6.0 | 2026-03-07 | Multi-Provider LLM 지원 (OpenAI, Google Gemini) 및 RAG 상태 표시기 추가 |
| v0.5.0 | 2026-03-06 | Phase 3 완료: 지식베이스 Export/Import 기능 구현 (`IndexManager`), 다크/라이트 테마 시스템 도입 (`SettingsPanel`) 및 불필요한 결제창 인터페이스 제거 |
| v0.4.2 | 2026-02-24 | ScopeTreeView 개선: `NON_DOC_EXTENSIONS` 기반 비문서(xml,css,이미지 등) 필터링 추가 및 폴더 description 표시 복원 |
| v0.4.1 | 2026-02-23 | ScopeTreeView CSS 스타일 추가 (아코디언 트리, 체크박스, 커넥터 라인) |
| v0.4.0 | 2026-02-23 | Phase 2.5 완료: Agentic RAG (계층 청킹, Hybrid Search, Query Decomposition), Tree-View Crawler UI, UI/UX 전면 개편(SVG 아이콘 마이그레이션) |
| v0.2.10 | 2026-02-21 | 중복 페이지 해싱 & 건너뛰기, Vector Embedding Metadata(페이지/섹션 제목) 강화 |
| v0.2.9 | 2026-02-21 | Markdown UI 요소 지원, DOM 기반 본문 추출, Markdown Semantic 청킹 개선 (v0.2.7~v0.2.9) |
| v0.2.6 | 2026-02-17 | gpt-5-mini 최적화 (temperature 제거, maxCompletionTokens, reasoning_effort) |
| v0.2.4 | 2026-02-17 | RAG 모델 gpt-4o-mini → gpt-5-mini 변경 |
| v0.2.3 | 2026-02-17 | LangChain ChatOpenAI apiKey 속성 수정 |
| v0.2.2 | 2026-02-17 | ChatPanel useChat 훅 리팩토링 (스트리밍 지원) |
| v0.2.1 | 2026-02-17 | Chat 탭 인덱스 목록 로드 구현 |
| v0.2.0 | 2026-02-17 | LLM 크롤링 범위 분석 + 사용자 확인 UI |
| v0.1.0 | — | 초기 구현 (크롤러, 벡터 DB, RAG 채팅) |

---

## 📄 라이선스

Private — 비공개 프로젝트
