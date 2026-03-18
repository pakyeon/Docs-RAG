# Privacy Policy for Docs RAG

**Last Updated: March 18, 2026**

Docs RAG is committed to protecting your privacy. This Privacy Policy explains how we handle your information when you use our Chrome Extension.

## 1. 100% Local Data Processing
Docs RAG is designed with a "Local First" philosophy. All core data processing happens directly on your machine:
- **Indexing**: The text extracted from documentation sites is stored in a local vector database (IndexedDB) on your computer.
- **Search**: All vector search and retrieval operations are performed locally using the Orama search engine.
- **Settings**: Your configuration and API keys are stored in Chrome's `storage.local`.

## 2. Information We Do Not Collect
We do not collect, store, or transmit any of the following to our own servers:
- Personal Identification Information (Name, Email, etc.)
- Browsing History (outside of the sites you explicitly choose to index)
- Authentication Credentials
- Financial or Billing Information

## 3. Third-Party API Usage
Docs RAG interacts with third-party AI providers (OpenAI, Google) based on your configuration:
- **Embeddings**: Text chunks are sent to the provider you've selected to generate vector embeddings.
- **Chat**: Your queries and retrieved context are sent to the LLM provider to generate responses.
- **Scope Analysis**: When you run site scope analysis, discovered URL groups and lightweight site structure context may be sent to the selected provider to classify documentation sections.
- **Privacy**: These interactions are governed by the privacy policies of the respective providers (OpenAI or Google). We do not have access to your API keys or the data sent to these providers.

## 4. Permissions Usage
- `sidePanel`: To provide a convenient chat interface alongside your documentation.
- `storage`: To save your settings and index metadata local to your browser.
- `tabs`: To query the current tab for quick autofill, create background crawl tabs, navigate them, and monitor loading during indexing.
- `scripting`: To inject packaged extraction logic only after you initiate indexing for a site.
- `downloads`: To allow you to export your data for backup or sharing.
- Optional host permissions (`http://*/*`, `https://*/*`): Access is requested per site when you explicitly analyze or index that site. Docs RAG does not keep blanket site access by default.

Docs RAG does not register blanket content scripts on every website. It uses `chrome.scripting` only for user-initiated extraction, and it does not inject remote or runtime-downloaded code.

## 5. Data Security
Since all data is stored locally, the security of your indexed data depends on the security of your local device and browser environment.

## 6. Changes to This Policy
We may update our Privacy Policy from time to time. We will notify you of any changes by posting the new Privacy Policy on this page.

## 7. Contact Us
If you have any questions about this Privacy Policy, please contact us via the GitHub repository issues page.
