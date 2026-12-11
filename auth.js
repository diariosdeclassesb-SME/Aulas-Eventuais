// auth.js

// Redireciona para o login se não estiver logado
async function verificarAutenticacao() {
    const { data: { session }, error } = await window.supabase.auth.getSession();
    if (error || !session) {
        window.location.href = 'index.html';
        return null;
    }
    return session.user;
}

// Pega o perfil do usuário (admin ou escola)
async function obterPerfil(userId) {
    if (!userId) return null;
    const { data, error } = await window.supabase
        .from('perfis')
        .select('*')
        .eq('id', userId)
        .single();
    
    if (error) {
        console.error('Erro ao buscar perfil:', error);
        return null;
    }
    return data;
}

// Logout
async function fazerLogout() {
    await window.supabase.auth.signOut();
    sessionStorage.clear();
    localStorage.clear();
    window.location.href = 'index.html';
}
window.fazerLogout = fazerLogout;

// Login na página inicial
document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('email').value;
            const senha = document.getElementById('senha').value;
            const btn = loginForm.querySelector('.btn-login');
            
            btn.disabled = true;
            btn.textContent = 'Entrando...';

            try {
                const { data, error } = await window.supabase.auth.signInWithPassword({ email, password: senha });
                if (error) throw error;

                const perfil = await obterPerfil(data.user.id);
                if (!perfil) throw new Error('Perfil não encontrado no sistema.');

                // Redireciona baseado no tipo
                if (perfil.tipo === 'admin') {
                    window.location.href = 'dashboard-admin.html';
                } else {
                    window.location.href = 'dashboard-escola.html';
                }
            } catch (error) {
                mostrarToast(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message, 'error');
                btn.disabled = false;
                btn.textContent = 'Entrar no Sistema';
            }
        });
    }
});

function mostrarToast(mensagem, tipo = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;
    toast.textContent = mensagem;
    toast.style.cursor = 'pointer';
    toast.title = 'Clique para fechar';
    document.body.appendChild(toast);

    // Tempo na tela proporcional ao tamanho do texto; erros e avisos ficam mais tempo
    const minimo = tipo === 'success' ? 3000 : 8000;
    const duracao = Math.min(Math.max(minimo, String(mensagem).length * 80), 20000);
    const timer = setTimeout(() => toast.remove(), duracao);
    toast.addEventListener('click', () => { clearTimeout(timer); toast.remove(); });
}
window.mostrarToast = mostrarToast;

// Alterar a própria senha (escola ou admin)
window.alterarSenha = async function () {
    const nova = prompt('Digite a nova senha (mínimo 8 caracteres):');
    if (nova === null) return;
    if (nova.length < 8) return mostrarToast('A senha deve ter pelo menos 8 caracteres.', 'error');
    const { error } = await window.supabase.auth.updateUser({ password: nova });
    if (error) return mostrarToast(error.message, 'error');
    mostrarToast('Senha alterada com sucesso!', 'success');
};
