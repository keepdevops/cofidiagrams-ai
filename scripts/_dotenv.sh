# Sourced by start.sh and status.sh: take the model server's settings from .env
# for anything not already set in the environment. Only these keys: .env also
# holds Docker-only values (LLAMA_URL, MATRIX_SAFE_URL) that are wrong on the host.
load_dotenv() {  # file
  local file="$1" key value
  [[ -f "$file" ]] || return 0
  for key in MODEL_DIR DIAGRAM_MODEL DIAGRAM_ENGINE LLAMA_PORT LLAMA_SERVER LLAMA_CTX; do
    [[ -n "${!key:-}" ]] && continue
    # last assignment wins; drop a trailing comment, spaces and surrounding quotes
    value="$(sed -n "s/^$key=//p" "$file" | tail -1 | tr -d '\r' \
      | sed -e 's/[[:space:]]#.*$//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/")"
    if [[ -n "$value" ]]; then export "$key=$value"; fi
  done
}
