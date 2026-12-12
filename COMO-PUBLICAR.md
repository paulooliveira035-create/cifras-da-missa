# Cifras da Missa: como colocar no ar

São 3 partes, uma vez só: **Supabase** (login e banco), **GitHub** (site no ar, grátis) e **convidar os amigos**.
Não precisa da VPS.

---

## 1. Supabase (banco de dados e login)

1. Entre em supabase.com e crie um projeto novo (**New project**). Nome: `cifras-da-missa`. Região: **South America (São Paulo)**. Guarde a senha do banco num lugar seguro (o app não usa, mas o Supabase pede).
2. Menu da esquerda **SQL Editor** → **New query**. Abra o arquivo `supabase/schema.sql`, copie tudo, cole e clique em **Run**. Deve aparecer "Success".
3. **Authentication → Sign In / Providers**:
   - **Email** ligado.
   - Desligue **Allow new users to sign up**. Assim só entra quem você convidar.
4. **Authentication → Emails → Magic Link**: no texto do e-mail, acrescente uma linha com o código:
   ```
   <p>Seu código: <b>{{ .Token }}</b></p>
   ```
   Salve. É esse código de 6 números que a pessoa digita no app (funciona melhor no celular que o link).
5. **Project Settings → API** (ou **Data API**): copie a **Project URL** e a chave **anon public**.
6. Abra o arquivo `config.js` e cole os dois entre as aspas:
   ```js
   export const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
   export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
   ```
   A chave **anon** pode ficar no site. **Nunca** use a chave `service_role`.

## 2. GitHub (colocar o site no ar)

1. No github.com: **New repository**. Nome: `cifras-da-missa`. Deixe **Public** (o GitHub Pages grátis precisa disso; no código não tem nenhuma letra de música nem senha, só o programa).
2. Na página do repositório: **Add file → Upload files**. Arraste estes arquivos e a pasta `js`:
   `index.html`, `style.css`, `config.js`, `icon.svg`, `manifest.webmanifest`, `js/` (com os 4 arquivos dentro).
   Clique em **Commit changes**.
3. **Settings → Pages**: em *Source* escolha **Deploy from a branch**, branch **main**, pasta **/ (root)** → **Save**.
4. Em 1 ou 2 minutos o site fica em: `https://SEU-USUARIO.github.io/cifras-da-missa/`

## 3. Ligar o site ao login

1. No Supabase: **Authentication → URL Configuration**.
   - **Site URL**: `https://SEU-USUARIO.github.io/cifras-da-missa/`
   - Em **Redirect URLs** adicione o mesmo endereço.
2. **Authentication → Users → Add user → Send invitation**: coloque o seu e-mail e o de cada amigo.
   Cada um recebe um convite; depois disso é só abrir o site, digitar o e-mail e o código.

O login fica salvo no aparelho, então cada pessoa só faz isso uma vez por celular.
Dica: no celular, "Adicionar à tela inicial" deixa o app com ícone, como um aplicativo.

## Bom saber

- **Limite de e-mails:** o envio de e-mails que vem de graça no Supabase tem um limite baixo por hora. Se vários amigos forem entrar no mesmo dia e o código não chegar, espere um pouco e tente de novo. Se virar problema, dá para ligar um serviço de e-mail grátis (ex.: Resend) em **Authentication → Emails → SMTP Settings**.
- **Mudar o app depois:** é só subir o arquivo novo no GitHub (Upload files de novo, ele substitui).
- **Domínio próprio** (opcional): compre no registro.br e configure em **Settings → Pages → Custom domain**. Depois troque o endereço também no passo 3.
- **Testar sem Supabase:** com o `config.js` vazio o app abre em "modo demonstração", com os dados só no aparelho.
