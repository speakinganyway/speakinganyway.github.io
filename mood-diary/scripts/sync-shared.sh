#!/usr/bin/env bash
# Правила раннего предупреждения живут в одном файле и нужны и сайту, и серверу.
# Источник — web/js/signals.js. После правок запустите этот скрипт перед деплоем функций.
set -euo pipefail
cd "$(dirname "$0")/.."
cp web/js/signals.js supabase/functions/_shared/signals.js
echo "signals.js скопирован в supabase/functions/_shared/"
