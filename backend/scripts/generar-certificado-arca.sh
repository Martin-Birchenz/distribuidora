#!/usr/bin/env bash
# Genera la llave privada y el pedido de certificado (CSR) para ARCA.
# Uso:   bash generar-certificado-arca.sh 27451689482 homo
#        (CUIT sin guiones, y "homo" para pruebas o "prod" para producción)
# Windows: abrilo con "Git Bash" (viene con Git). Mac/Linux: la terminal.
set -euo pipefail

CUIT="${1:-}"; AMB="${2:-homo}"
if ! [[ "$CUIT" =~ ^[0-9]{11}$ ]]; then echo "Falta el CUIT (11 números, sin guiones). Ejemplo: bash $0 27451689482 homo"; exit 1; fi
if [[ "$AMB" != "homo" && "$AMB" != "prod" ]]; then echo "El ambiente tiene que ser homo o prod."; exit 1; fi
command -v openssl >/dev/null || { echo "No encontré openssl. En Windows usá Git Bash."; exit 1; }

CARPETA="certificado-arca-$AMB"
mkdir -p "$CARPETA"
KEY="$CARPETA/mbsoftware-$AMB.key"
CSR="$CARPETA/mbsoftware-$AMB.csr"
if [[ -e "$KEY" ]]; then echo "Ya existe $KEY. No lo piso. Borralo a propósito si querés empezar de nuevo."; exit 1; fi

openssl genrsa -out "$KEY" 2048 2>/dev/null
chmod 600 "$KEY" 2>/dev/null || true
# MSYS_NO_PATHCONV evita que Git Bash en Windows rompa el "/C=AR/..."
MSYS_NO_PATHCONV=1 openssl req -new -key "$KEY" -out "$CSR" \
  -subj "/C=AR/O=MB Software/CN=mbsoftware-$AMB/serialNumber=CUIT $CUIT"

echo
echo "Listo. Se creó la carpeta: $CARPETA"
echo "  - $CSR   -> ESTE es el que subís a ARCA."
echo "  - $KEY   -> la llave PRIVADA. No la subas a ningún lado, no la mandes por chat ni la guardes en Git."
