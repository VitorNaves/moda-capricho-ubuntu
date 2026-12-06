#!/usr/bin/env bash
# Deixa o sistema ZERADO (sem produtos, estoque, vendas, usuários e fotos).
# Por segurança, NÃO apaga: move tudo para dados-antigos/AAAAMMDD-HHMMSS (apague essa pasta depois, se quiser).
# Uso:  sudo bash zerar-dados.sh
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(id -u)" -ne 0 ]; then echo "Rode com sudo:  sudo bash zerar-dados.sh"; exit 1; fi

echo "ATENÇÃO: isto remove produtos, estoque, vendas, usuários e fotos do sistema."
echo "Uma cópia fica guardada em dados-antigos/ (nada é apagado de imediato)."
read -r -p "Digite ZERAR para confirmar: " resp
[ "$resp" = "ZERAR" ] || { echo "Cancelado. Nada foi alterado."; exit 1; }

docker compose stop capricho
destino="dados-antigos/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$destino"
for p in data uploads backups; do
  [ -d "dados/$p" ] && mv "dados/$p" "$destino/$p"
done
mkdir -p dados/data dados/uploads dados/backups
chown -R 1000:1000 dados
docker compose start capricho
echo
echo "Pronto: sistema zerado. A cópia antiga está em: $destino"
echo "O administrador será recriado com a senha do ADMIN_PASSWORD do arquivo .env"
echo "(se estiver vazio, veja a senha gerada em:  docker compose logs capricho)"
