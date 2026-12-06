#!/usr/bin/env bash
# Prepara o Ubuntu Server: instala Docker + Compose, libera o firewall e cria as pastas de dados.
# Uso (dentro da pasta do projeto):  sudo bash ubuntu-setup.sh
set -euo pipefail
cd "$(dirname "$0")"

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode com sudo:  sudo bash ubuntu-setup.sh"; exit 1
fi

echo "==> Instalando o Docker (se ainda não houver)..."
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y curl ca-certificates
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
if [ -n "${SUDO_USER:-}" ]; then usermod -aG docker "$SUDO_USER"; fi
docker compose version

echo "==> Criando as pastas de dados (banco, fotos e backups)..."
mkdir -p dados/data dados/uploads dados/backups
chown -R 1000:1000 dados      # o sistema roda dentro do Docker com o usuário 1000

echo "==> Configurando o firewall (ufw)..."
if command -v ufw >/dev/null 2>&1; then
  # descobre a porta do SSH para não te trancar para fora do servidor
  SSH_PORT="$( (sshd -T 2>/dev/null || true) | awk '/^port /{print $2; exit}')"
  SSH_PORT="${SSH_PORT:-22}"
  ufw allow "${SSH_PORT}/tcp"
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw allow 443/udp
  ufw --force enable
  ufw status
else
  echo "ufw não encontrado: libere as portas 80 e 443 no firewall do seu provedor."
fi

echo
echo "Pronto. Saia e entre de novo no SSH (para o grupo 'docker' valer). Depois:"
echo "   cp .env.example .env && nano .env"
echo "   docker compose up -d --build"
