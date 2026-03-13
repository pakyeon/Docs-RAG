# Docs RAG — Chrome Extension

<div align="center">
  <img src="./public/images/logo.png" alt="Docs RAG Logo" width="200" />
</div>

<p align="center">
  <a href="https://github.com/yourusername/docs-rag-extension"><img src="https://img.shields.io/badge/version-v1.0.0-brightgreen" alt="Version"></a> · RAG chatbot for framework documentation — index any docs site and ask questions with AI
</p>

프레임워크/라이브러리 공식 문서 사이트를 크롤링하여 로컬 벡터 DB에 인덱싱한 뒤, LLM 기반 RAG로 질문-응답하는 Chrome 확장 프로그램입니다.

<div align="center">
  <img src="./public/images/description_01.png" alt="Docs RAG Screenshot" width="700" />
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