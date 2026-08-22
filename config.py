from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.2:latest # Updated to latest version"
    embedding_model: str = "nomic-embed-text"

    faiss_index_path: str = "./faiss_index"

    chunk_size: int = 400
    chunk_overlap: int = 50

    retriever_k: int = 3
    score_threshold: float = 0.2

    top_results_per_query: int = 2
    max_context_documents: int = 6

    data_folder: str = "./data"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8"
    )


settings = Settings()