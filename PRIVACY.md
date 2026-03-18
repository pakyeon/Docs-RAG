# Privacy Policy for Docs RAG

**Last Updated: March 19, 2026**

Docs RAG is a local-first Chrome Extension for indexing technical documentation websites and querying them with AI. This policy explains what data is stored, when third-party AI providers are involved, and how Chrome permissions are used.

## 1. Local-First Data Processing
Most Docs RAG functionality runs directly in your browser:
- **Indexed documentation content** is stored locally in IndexedDB on your device.
- **Search and retrieval** run locally against the on-device index.
- **Settings and UI state** such as provider selection, API keys, recent thread metadata, active thread state, selected index scope, and recent crawl scope are stored in Chrome `storage.local`.

Docs RAG does not send this data to developer-operated servers.

## 2. Data We Do Not Collect
We do not collect or store any of the following on our own servers:
- Personal identification information such as name, email address, or phone number.
- Billing or financial information.
- Authentication credentials for websites you browse.
- General browsing history outside the sites you explicitly analyze or index.

## 3. Data That May Be Stored Locally
Depending on the features you use, the following information may be stored in your browser:
- Documentation page text, titles, headings, and metadata for sites you explicitly index.
- Your questions, AI responses, and recent conversation thread metadata.
- Selected index scope, crawl page selections, and recent crawl preferences.
- API keys and provider settings that you enter.

You can remove this data by deleting threads, deleting indexes, resetting extension data, or uninstalling the extension.

## 4. Third-Party AI Provider Usage
Docs RAG can interact with third-party AI providers that you choose and configure, such as OpenAI or Google:
- **Embeddings**: indexed text chunks may be sent to the provider you selected to generate embeddings.
- **Chat responses**: your question and retrieved document context may be sent to the selected provider to generate an answer.
- **Scope analysis**: URL groups and lightweight site structure context may be sent to the selected provider while analyzing which documentation pages should be crawled.

These requests go directly from your browser session to the configured provider. Their handling of data is governed by their own privacy policies.

## 5. Chrome Permissions Usage
Docs RAG uses the following Chrome permissions:
- `sidePanel`: to provide the documentation chat interface beside the current site.
- `storage`: to store settings, thread metadata, selected scope, and local extension state.
- `tabs`: to inspect the active tab, create background crawl tabs, navigate them, and monitor page loading while indexing.
- `scripting`: to inject packaged extraction logic only after you initiate analysis or indexing for a site.
- `downloads`: to export indexes for backup or transfer.
- Optional host permissions (`http://*/*`, `https://*/*`): requested per site only when you explicitly analyze or index that site.

Docs RAG does not register blanket content scripts for all websites and does not inject remote or runtime-downloaded code.

## 6. Remote Code
Docs RAG does not download and execute remote JavaScript code. All extension logic runs from the packaged extension files. External network requests are limited to the AI provider APIs you choose to use and normal site crawling or retrieval initiated by you.

## 7. Data Retention and Deletion
Data remains on your device until you remove it. You can:
- delete conversation threads from the chat UI,
- delete indexed documentation sets,
- reset extension settings and local data,
- uninstall the extension to remove Chrome-managed local storage.

## 8. Data Security
Because Docs RAG stores data locally, the security of your indexed content and settings depends on the security of your device, browser profile, and any third-party AI providers you configure.

## 9. Changes to This Policy
We may update this Privacy Policy from time to time. The latest version will be published in this file with an updated effective date.

## 10. Contact
If you have questions about this Privacy Policy, please use the GitHub repository issue tracker for the project.
