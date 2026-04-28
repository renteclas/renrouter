# AL Transportes — Deploy no Render.com

## Passo a passo completo

### 1. Criar conta no GitHub
Acesse https://github.com e crie uma conta gratuita (se ainda não tiver).

### 2. Criar repositório no GitHub
1. Clique em **New repository**
2. Nome: `al-transportes` (ou qualquer nome)
3. Deixe como **Private** (recomendado)
4. Clique em **Create repository**
5. Faça upload de todos os arquivos desta pasta para o repositório

### 3. Criar conta no Render.com
Acesse https://render.com e crie uma conta gratuita.
Recomendado: entre com a conta do GitHub (facilita o deploy).

### 4. Criar o serviço no Render
1. No painel do Render, clique em **New → Web Service**
2. Conecte seu repositório do GitHub
3. Preencha os campos:
   - **Name:** al-transportes
   - **Runtime:** Node
   - **Build Command:** *(deixe em branco)*
   - **Start Command:** `node app.js`
   - **Plan:** Free

### 5. Configurar variáveis de ambiente
Ainda na tela de criação (ou depois em **Environment**), adicione:

| Key                    | Value         |
|------------------------|---------------|
| AL_SENHA_EDITOR        | sua_senha_aqui|
| AL_SENHA_VISUALIZADOR  | outra_senha   |
| RENDER                 | true          |

> ⚠️ Troque as senhas antes de criar o serviço!

### 6. Configurar o disco persistente
1. Vá em **Disks → Add Disk**
2. Preencha:
   - **Name:** dados-altransportes
   - **Mount Path:** /var/dados
   - **Size:** 1 GB (gratuito)
3. Clique em **Save**

### 7. Deploy
Clique em **Create Web Service**. O Render vai:
- Clonar seu repositório
- Instalar dependências
- Iniciar o servidor

Após alguns minutos, você receberá uma URL no formato:
`https://al-transportes.onrender.com`

---

## ⚡ Importante: servidor "dorme" no plano gratuito

No plano gratuito do Render, o servidor entra em modo de espera após
**15 minutos sem uso**. Na primeira visita depois disso, pode demorar
até **30 segundos** para acordar — isso é normal.

A tela de login já exibe um aviso sobre isso para os usuários.

---

## 💾 Backup dos dados

Como o banco de dados fica no disco persistente, os dados **não são
perdidos** ao reiniciar o servidor.

Mesmo assim, é recomendado fazer backup periódico:
1. Faça login como **Editor**
2. Acesse: `https://seu-site.onrender.com/api/backup`
3. Um arquivo `backup-altransportes-*.json` será baixado

Para restaurar um backup:
- Use a funcionalidade de Restore no sistema (POST /api/restore)

---

## 🔧 Alterar senhas depois do deploy

1. No painel do Render, acesse seu serviço
2. Vá em **Environment**
3. Altere os valores de `AL_SENHA_EDITOR` ou `AL_SENHA_VISUALIZADOR`
4. Clique em **Save Changes** — o servidor reinicia automaticamente
