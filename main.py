from fastapi import FastAPI
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware

from langchain_community.document_loaders import PyPDFLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import FAISS

from langchain_ollama import ChatOllama
from langchain_ollama import OllamaEmbeddings

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.documents import Document
from collections import OrderedDict
from typing import Optional
import asyncio
import os
import re
import json
from config import settings

# =====================================================
# CONFIGURATION
# =====================================================

DATA_FOLDER = settings.data_folder
OLLAMA_MODEL = settings.ollama_model
EMBEDDING_MODEL = settings.embedding_model
CHUNK_SIZE = settings.chunk_size
CHUNK_OVERLAP = settings.chunk_overlap
RETRIEVER_K = settings.retriever_k
SCORE_THRESHOLD = settings.score_threshold
TOP_RESULTS_PER_QUERY=settings.top_results_per_query
MAX_CONTEXT_DOCUMENTS = settings.max_context_documents      
# =====================================================
# RESPONSE MODELS
# =====================================================

class DocumentInfo(BaseModel):
    filename: str
    path: str
    size_kb: float
    page_count: int

class PolicyResult(BaseModel):
    content: str
    score: float
    source: Optional[str] = None
    page: int = 0


class ChatRequest(BaseModel):
    message: str


# =====================================================
# FASTAPI INIT
# =====================================================

app = FastAPI()


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =====================================================
# LOAD DOCUMENTS
# =====================================================
print("Loading HR documents...")

all_docs = []

if not os.path.exists(DATA_FOLDER):

    raise FileNotFoundError(
        f"Data folder not found: {DATA_FOLDER}"
    )

for file in os.listdir(DATA_FOLDER):

    if file.lower().endswith(".pdf"):

        print(f"Reading: {file}")

        file_path = os.path.join(
            DATA_FOLDER,
            file
        )

        loader = PyPDFLoader(
            file_path
        )

        documents = loader.load()

        all_docs.extend(documents)

print(
    f"Total documents loaded: {len(all_docs)}"
)


# =====================================================
# SPLIT DOCUMENTS BY POLICY SECTION
# =====================================================

section_header_re = re.compile(
    r"\n(?=\d+\.\s[A-Z])"
)


docs = []


for page_doc in all_docs:

    parts = section_header_re.split(
        page_doc.page_content
    )

    for part in parts:

        part = part.strip()

        if not part:
            continue


        # -------------------------------------------------
        # Remove disclaimer
        # -------------------------------------------------

        part = re.split(
            r"\nDisclaimer\b",
            part,
            flags=re.IGNORECASE
        )[0].strip()

        if not part:
            continue

 # -------------------------------------------------
        # Extract section header
        # -------------------------------------------------

        lines = part.splitlines()

        section_header = (
            lines[0].strip()
            if lines
            else "Unknown"
        )

        # -------------------------------------------------
        # Add section metadata
        # -------------------------------------------------

        metadata = dict(page_doc.metadata)

        metadata["section"] = section_header
        docs.append(
            Document(
                page_content=part,
                metadata=metadata
            )
        )


# =====================================================
# SECONDARY CHUNKING
# =====================================================

long_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE,
    chunk_overlap=CHUNK_OVERLAP
)


final_docs = []


for d in docs:

    if len(d.page_content) > 500:

        chunks = long_splitter.split_documents(
            [d]
        )

        final_docs.extend(chunks)

    else:

        final_docs.append(d)


docs = final_docs


print(
    f"Total chunks created: {len(docs)}"
)

# =====================================================
# DEBUG CHUNK METADATA
# =====================================================

for i, doc in enumerate(docs[:10]):

    print(
        f"\nChunk {i + 1}"
    )

    print(
        f"Section: {doc.metadata.get('section', 'Unknown')}"
    )

    print(
        f"Page: {doc.metadata.get('page', 0)}"
    )

    print(
        f"Content: {doc.page_content[:200]}"
    )

# =====================================================
# OLLAMA EMBEDDINGS
# =====================================================

print(
    f"Loading embedding model: {EMBEDDING_MODEL}"
)


embeddings = OllamaEmbeddings(
    model=EMBEDDING_MODEL
)


print("Embeddings ready")


# =====================================================
# CREATE FAISS VECTOR DB
# =====================================================

print("Creating FAISS index...")


vectorstore = FAISS.from_documents(
    docs,
    embeddings,
    distance_strategy="COSINE",
)


print("FAISS index ready!")


# =====================================================
# LOAD OLLAMA MODEL
# =====================================================

print(
    f"Loading LLM: {OLLAMA_MODEL}"
)


llm = ChatOllama(
    model=OLLAMA_MODEL,
    temperature=0,
    num_predict=256,
    num_ctx=2048,
)


print("LLM ready!")


# =====================================================
# QUERY DECOMPOSITION PROMPT
# =====================================================

decomposition_prompt = ChatPromptTemplate.from_template(
    """
You are a query decomposition system for an HR document
search engine.

Your job is ONLY to determine whether the user's question
contains multiple distinct information needs.

If the question contains multiple distinct topics:

- Split them into independent search queries.
- Each query must represent exactly one information need.
- Make each query self-contained.
- Preserve the user's terminology.
- Add "policy" when appropriate.
- Do not answer the question.
- Do not invent topics.
- Do not add information that is not implied by the question.

If the question contains only one information need:

- Return the original question as a single query.

Return ONLY a valid JSON array of strings.

Examples:

Question:
Leave, Increment and smoking policy

Output:
["leave policy", "salary increment policy", "smoking policy"]

Question:
remote work, break and termination policy

Output:
["remote work policy", "break policy", "termination policy"]

Question:
Leave, compensation benefits, and smoking

Output:
["leave policy", "compensation benefits policy", "smoking policy"]

Question:
What is the annual leave policy?

Output:
["What is the annual leave policy?"]

Question:
What is the employee referral bonus?

Output:
["What is the employee referral bonus?"]

Question:
{question}

Output:
"""
)


# =====================================================
# ANSWER PROMPT
# =====================================================
NOT_FOUND_MESSAGE = "I could not find this information in the HR documents."

_answer_prompt_text = """
You are an HR assistant.
The context below is organized into topic blocks, each starting with
"### Topic: <topic>". Each block contains ONLY the retrieved content
relevant to that topic.

Rules:

1. Answer each topic block using ONLY the content inside that block.
2. Do not require the content to explicitly use the topic's exact
   wording — bullet points inside a broader section (e.g. a bonus
   mentioned inside "Compensation & Benefits") still count as an
   answer for that topic.
3. If a topic block has no content, or the content does not actually
   address it, respond for that topic with:

"{NOT_FOUND_MESSAGE}"

4. Do not include information from other topic blocks.
5. Do not omit relevant bullet points.
6. Do not invent or assume information.

Context:

{context}

Question:

{question}

Answer:
"""

answer_prompt = ChatPromptTemplate.from_template(
    _answer_prompt_text.replace("{NOT_FOUND_MESSAGE}", NOT_FOUND_MESSAGE)
)


# =====================================================
# HELPER: CLEAN JSON RESPONSE
# =====================================================

def parse_decomposition_response(response_text, original_question):
    text = response_text.strip()

    # Find every JSON-array-looking substring, try the LAST one that parses.
    # The model's real answer to the actual question is always last,
    # since the actual question is the last one in the prompt.
    candidates = re.findall(r"\[[\s\S]*?\]", text)

    for candidate in reversed(candidates):
        try:
            result = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(result, list) and all(isinstance(i, str) for i in result):
            cleaned = [q.strip() for q in result if q.strip()]
            if cleaned:
                # dedupe, preserve order
                seen = set()
                unique = []
                for q in cleaned:
                    n = q.lower().strip()
                    if n not in seen:
                        seen.add(n)
                        unique.append(q)
                return unique

    print("WARNING: Query decomposition returned invalid JSON.")
    print(f"Raw response: {response_text}")
    return [original_question]


# =====================================================
# DYNAMIC QUERY DECOMPOSITION
# =====================================================

async def decompose_query(
    question: str
) -> list[str]:

    """
    Dynamically decomposes the user question
    using the LLM.

    No static policy-topic dictionary is required.
    """

    print(
        "\n========== QUERY DECOMPOSITION =========="
    )

    print(
        f"Original query: {question}"
    )


    try:

        formatted_prompt = decomposition_prompt.format(
            question=question
        )


        response =  await asyncio.to_thread(
            llm.invoke,
            formatted_prompt
        )


        response_text = response.content


        queries = parse_decomposition_response(
            response_text,
            question
        )


    except Exception as ex:

        print(
            "WARNING: Query decomposition failed."
        )

        print(
            f"Error: {ex}"
        )

        # Safe fallback:
        # search using the original question.

        queries = [question]


    print(
        f"Sub-queries: {queries}"
    )

    print(
        "==========================================\n"
    )


    return queries


# =====================================================
# DOCUMENT RETRIEVAL
# =====================================================

async def retrieve_documents(
    question: str
):

    queries = await decompose_query(
        question
    )


    all_results = []


    # =================================================
    # SEARCH EACH QUERY
    # =================================================

    for query in queries:

        print(
            f"\n--- Retrieval for: {query} ---"
        )


        try:

            results = await asyncio.to_thread(
                vectorstore.similarity_search_with_relevance_scores,
                    query,
                    k=RETRIEVER_K
            )


        except Exception as ex:

            print(
                f"Retrieval error for query "
                f"'{query}': {ex}"
            )

            continue


        # -------------------------------------------------
        # DEBUG RETRIEVAL RESULTS
        # -------------------------------------------------

        for i, (doc, score) in enumerate(
            results
        ):

            print(
                f"--- Chunk {i + 1} ---"
            )

            print(
                f"Score: {score:.4f}"
            )

            print(
                "Source: "
                f"{doc.metadata.get('source', 'unknown')}"
            )

            print(
                "Page: "
                f"{doc.metadata.get('page', 0)}"
            )

            print(
                "Content preview: "
                f"{doc.page_content[:200]}"
            )

            print()


        # =================================================
        # SORT RESULTS BY RELEVANCE
        # =================================================

        results.sort(
            key=lambda x: x[1],
            reverse=True
        )


        # =================================================
        # SELECT BEST RESULTS FOR THIS QUERY
        # =================================================

        best_results = []


        if results:

            best_doc, best_score = results[0]

            print(
                f"Best score for '{query}': "
                f"{best_score:.4f}"
            )


            # -------------------------------------------------
            # BEST RESULT MUST PASS THRESHOLD
            # -------------------------------------------------

            if best_score >= SCORE_THRESHOLD:

                best_results.append(
                    (
                        best_doc,
                        best_score,
                        query
                    )
                )


                # -------------------------------------------------
                # ADD ADDITIONAL RESULTS IF CONFIGURED
                # -------------------------------------------------

                for doc, score in results[1:]:

                    #if score < MIN_RELEVANCE_SCORE:
                    if len(best_results) >= TOP_RESULTS_PER_QUERY:
                        break          # works, though `break` here would be cleaner/fast
                    if score < SCORE_THRESHOLD:
                        continue
                    best_results.append(
                        (
                            doc,
                            score,
                            query
                        )
                    )

                    # if len(best_results) >= TOP_RESULTS_PER_QUERY:
                    #     break


        print(
            f"Selected top {len(best_results)} "
            f"result(s) for query: {query}"
        )


        # =================================================
        # ADD RESULTS
        # =================================================

        all_results.extend(
            best_results
        )


    # =====================================================
    # NO RESULTS
    # =====================================================

    if not all_results:

        print(
            "\nNo documents passed the relevance threshold."
        )

        return []


    # =====================================================
    # DEDUPLICATE DOCUMENTS
    # =====================================================

    unique_results = {}


    for doc, score, query in all_results:

        # Content is a practical unique key for
        # the current small HR document.

        key = doc.page_content.strip()


        # Keep highest score.

        if (
            key not in unique_results
            or score > unique_results[key][1]
        ):

            unique_results[key] = (
                doc,
                score,
                query
            )


    # =====================================================
    # SORT BY RELEVANCE
    # =====================================================

    final_results = sorted(
        unique_results.values(),
        key=lambda x: x[1],
        reverse=True
    )


    # =====================================================
    # LIMIT FINAL CONTEXT
    # =====================================================

    final_results = final_results[
        :MAX_CONTEXT_DOCUMENTS
    ]


    # =====================================================
    # FINAL RETRIEVAL DEBUGGING
    # =====================================================

    print(
        "\n========== FINAL RETRIEVAL =========="
    )


    for doc, score, query in final_results:

        print(
            f"Score: {score:.4f} | "
            f"Query: {query}"
        )

        print(
            f"Source: "
            f"{doc.metadata.get('source', 'unknown')}"
        )

        print(
            f"Page: "
            f"{doc.metadata.get('page', 0)}"
        )

        print(
            f"Content: "
            f"{doc.page_content[:250]}"
        )

        print(
            "------------------------------------"
        )


    print(
        "====================================\n"
    )


    return final_results


# =====================================================
# CHAT ENDPOINT
# =====================================================

@app.post("/chat")
async def chat(
    req: ChatRequest
):

    try:

        question = req.message.strip()


        # =================================================
        # VALIDATE QUESTION
        # =================================================

        if not question:

            return {
                "success": False,
                "error": "Question cannot be empty."
            }


        # =================================================
        # RETRIEVE DOCUMENTS
        # =================================================

        scored_docs = await retrieve_documents(
            question
        )


        # =================================================
        # NO RELEVANT DOCUMENTS
        # =================================================

        if not scored_docs:

            return {
                "success": True,
                "question": question,
                "reply": (
                    "I could not find this information "
                    "in the HR documents."
                ),
                "sources": []
            }


        # =================================================
        # EXTRACT DOCUMENTS
        # =================================================

        relevant_docs = [

            doc

            for doc, score, query
            in scored_docs

        ]


        # =================================================
        # BUILD CONTEXT — grouped by sub-query
        # =================================================

        grouped = OrderedDict()

        for doc, score, query in scored_docs:
            grouped.setdefault(query, []).append(doc)

        context_parts = []

        for query, docs_for_query in grouped.items():

            block = (
                f"### Topic: {query}\n\n"
                + "\n\n".join(
                    doc.page_content
                    for doc in docs_for_query
                )
            )

            context_parts.append(block)
            context = "\n\n---\n\n".join(context_parts)

        # =================================================
        # CREATE FINAL ANSWER PROMPT
        # =================================================

        final_prompt = answer_prompt.format(
            context=context,
            question=question
        )



        # =================================================
        # ASK LLM
        # =================================================

        response = await asyncio.to_thread(
            llm.invoke,
            final_prompt
        )
        reply_text = response.content.strip()


        # =================================================
        # BUILD STRUCTURED SOURCES
        # =================================================


        if reply_text == NOT_FOUND_MESSAGE:
            sources = []
        else:
            sources = []
            for doc, score, query in scored_docs:
                source_file = doc.metadata.get("source", None)
                if source_file:
                    source_file = os.path.basename(source_file)
                page = doc.metadata.get("page", 0)
                sources.append(
                    PolicyResult(
                        content=doc.page_content,
                        score=round(float(score), 4),
                        source=source_file,
                        page=page,
                    )
                )


        # =================================================
        # RETURN RESPONSE
        # =================================================

        return {

            "success": True,

            "question": question,

            "reply": reply_text,

            "sources": [
                source.model_dump()
                for source in sources
            ]

        }


    except Exception as ex:

        print(
            f"CHAT ERROR: {ex}"
        )


        return {

            "success": False,

            "error": str(ex)

        }