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

from typing import Optional
import os
import re


# =====================================================
# RESPONSE MODELS
# =====================================================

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

DATA_FOLDER = "data"

for file in os.listdir(DATA_FOLDER):

    if file.endswith(".pdf"):

        print(f"Reading: {file}")

        loader = PyPDFLoader(
            f"{DATA_FOLDER}/{file}"
        )

        documents = loader.load()

        all_docs.extend(documents)

print(f"Total documents loaded: {len(all_docs)}")


# =====================================================
# SPLIT DOCUMENTS
# =====================================================

section_header_re = re.compile(
    r'\n(?=\d+\.\s[A-Z])'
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

        # Drop trailing disclaimer text
        part = re.split(
            r'\nDisclaimer\b',
            part
        )[0].strip()

        docs.append(
            Document(
                page_content=part,
                metadata=page_doc.metadata
            )
        )


# =====================================================
# SECONDARY PASS
# Only split if section genuinely runs long
# =====================================================

long_splitter = RecursiveCharacterTextSplitter(
    chunk_size=500,
    chunk_overlap=50
)

final_docs = []

for d in docs:

    if len(d.page_content) > 600:

        final_docs.extend(
            long_splitter.split_documents([d])
        )

    else:

        final_docs.append(d)


docs = final_docs

print(f"Total chunks created: {len(docs)}")


# =====================================================
# OLLAMA EMBEDDINGS
# =====================================================

embeddings = OllamaEmbeddings(
    model="nomic-embed-text"
)

print("Embeddings ready")


# =====================================================
# CREATE FAISS VECTOR DB
# =====================================================

vectorstore = FAISS.from_documents(
    docs,
    embeddings,
    distance_strategy="COSINE",
)

print("FAISS index ready!")


# =====================================================
# LOAD OLLAMA MODEL
# =====================================================

llm = ChatOllama(
    model="llama3.1:8b",
    temperature=0,
    num_predict=256,
    num_ctx=2048,
)

print("LLM ready!")


# =====================================================
# PROMPT TEMPLATE
# =====================================================

prompt = ChatPromptTemplate.from_template("""
You are an HR assistant.

Answer ONLY using the provided HR policy context.

Only include information that directly answers the question.
Do NOT include unrelated policy sections, even if they appear in the context below.
If the context contains multiple sections but only one is relevant to the question, use only that one and ignore the rest.

If the answer spans multiple sections that are ALL directly relevant to the question, combine them into a single complete answer. Do not omit bullet points from the relevant section(s).

If the information is not present in the context, respond exactly:
"I could not find this information in the HR documents."

Context:
{context}

Question:
{question}

Answer:
""")


# =====================================================
# CHAT ENDPOINT
# =====================================================

@app.post("/chat")
def chat(req: ChatRequest):

    try:

        question = req.message

        # ---------------------------------------------
        # SEARCH RELEVANT DOCUMENTS WITH SCORES
        # ---------------------------------------------

        scored_docs = (
            vectorstore.similarity_search_with_relevance_scores(
                question,
                k=3
            )
        )


        # ---------------------------------------------
        # RETRIEVAL DEBUG
        # ---------------------------------------------

        print("\n========== RETRIEVAL DEBUG ==========")

        if not scored_docs:

            print("No documents retrieved.")

        else:

            for doc, score in scored_docs:

                print(
                    f"Score: {score:.4f}"
                )

                print(
                    f"Source: "
                    f"{doc.metadata.get('source')}"
                )

                print(
                    f"Page: "
                    f"{doc.metadata.get('page', 0)}"
                )

                print(
                    f"Content: "
                    f"{doc.page_content[:300]}"
                )

                print("-------------------------------------")

        print("=====================================\n")


        # ---------------------------------------------
        # NO RESULTS
        # ---------------------------------------------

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


        # ---------------------------------------------
        # EXTRACT DOCUMENTS
        # ---------------------------------------------

        relevant_docs = [
            doc
            for doc, score in scored_docs
        ]


        # ---------------------------------------------
        # BUILD CONTEXT
        # ---------------------------------------------

        context = "\n\n".join(
            [
                doc.page_content
                for doc in relevant_docs
            ]
        )


        # ---------------------------------------------
        # CREATE FINAL PROMPT
        # ---------------------------------------------

        final_prompt = prompt.format(
            context=context,
            question=question
        )


        # ---------------------------------------------
        # ASK OLLAMA
        # ---------------------------------------------

        response = llm.invoke(
            final_prompt
        )


        # ---------------------------------------------
        # BUILD STRUCTURED SOURCES
        # ---------------------------------------------

        sources = []

        for doc, score in scored_docs:

            source_file = doc.metadata.get(
                "source",
                None
            )

            if source_file:

                source_file = os.path.basename(
                    source_file
                )


            sources.append(
                PolicyResult(
                    content=doc.page_content,
                    score=round(
                        float(score),
                        4
                    ),
                    source=source_file
                )
            )


        # ---------------------------------------------
        # RETURN RESPONSE
        # ---------------------------------------------

        return {
            "success": True,
            "question": question,
            "reply": response.content,
            "sources": [
                {
                    **source.model_dump(),
                    "page": doc.metadata.get(
                        "page",
                        0
                    )
                }
                for source, (doc, score)
                in zip(
                    sources,
                    scored_docs
                )
            ]
        }


    except Exception as ex:

        return {
            "success": False,
            "error": str(ex)
        }