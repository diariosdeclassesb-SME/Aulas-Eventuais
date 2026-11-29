// admin.js
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let escolas = [];

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;
    const perfil = await obterPerfil(user.id);
    if (perfil?.tipo !== 'admin') { window.location.href = 'dashboard-escola.html'; return; }

    document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn, .tab-content').forEach(el => el.classList.remove('active'));
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
    }));

    await carregarEscolas();
    carregarEventuais();
    carregarProfessores();
    carregarMotivos();
});

// ===== ESCOLAS =====
async function carregarEscolas() {
    const { data } = await window.supabase.from('escolas').select('*').order('nome');
    escolas = data || [];
    $('tabelaEscolas').querySelector('tbody').innerHTML = escolas.map(e =>
        `<tr><td>${esc(e.nome)}</td><td>${esc(e.email) || '-'}</td><td>${e.id}</td></tr>`).join('');
    const opts = escolas.map(e => `<option value="${e.id}">${esc(e.nome)}</option>`).join('');
    $('profEscola').innerHTML = '<option value="">Selecione...</option>' + opts;
    $('filtroEscolaProf').innerHTML = '<option value="">Todas as escolas</option>' + opts;
}

$('formEscola').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('escolas')
        .insert([{ nome: $('escolaNome').value.trim(), email: $('escolaEmail').value.trim() || null }]);
    if (error) return mostrarToast(error.message, 'error');
    e.target.reset(); mostrarToast('Escola cadastrada!'); carregarEscolas();
});

// ===== EVENTUAIS (lista geral, sem escola) =====
async function carregarEventuais() {
    const { data } = await window.supabase.from('professores')
        .select('id, nome, telefone, professor_categorias(categoria)')
        .eq('tipo_vinculo', 'eventual').eq('ativo', true).order('nome');
    $('tabelaEventuais').querySelector('tbody').innerHTML = (data || []).map(p => `
        <tr><td>${esc(p.nome)}</td><td>${esc(p.telefone) || '-'}</td>
        <td>${p.professor_categorias.map(c => c.categoria).join(', ')}</td>
        <td><button class="btn-danger" onclick="desativar(${p.id}, carregarEventuais)">Desativar</button></td></tr>`).join('');
}

$('formEventual').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cats = [...document.querySelectorAll('input[name="evCat"]:checked')].map(c => c.value);
    if (!cats.length) return mostrarToast('Selecione ao menos uma categoria.', 'error');

    const { data: prof, error } = await window.supabase.from('professores')
        .insert([{ nome: $('evNome').value.trim(), telefone: $('evTel').value.trim(), tipo_vinculo: 'eventual' }])
        .select().single();
    if (error) return mostrarToast(error.message, 'error');

    const { error: e2 } = await window.supabase.from('professor_categorias')
        .insert(cats.map(categoria => ({ professor_id: prof.id, categoria })));
    if (e2) return mostrarToast(e2.message, 'error');

    e.target.reset(); mostrarToast('Eventual cadastrado!'); carregarEventuais();
});

// ===== PROFESSORES POR ESCOLA =====
async function carregarProfessores() {
    let q = window.supabase.from('professores').select('id, nome, tipo_vinculo, escolas(nome)')
        .in('tipo_vinculo', ['efetivo', 'contratado']).eq('ativo', true).order('nome');
    if ($('filtroEscolaProf').value) q = q.eq('escola_id', $('filtroEscolaProf').value);
    const { data } = await q;
    $('tabelaProfessores').querySelector('tbody').innerHTML = (data || []).map(p => `
        <tr><td>${esc(p.nome)}</td><td>${p.tipo_vinculo}</td><td>${esc(p.escolas?.nome)}</td>
        <td><button class="btn-danger" onclick="desativar(${p.id}, carregarProfessores)">Remover</button></td></tr>`).join('');
}
$('filtroEscolaProf').addEventListener('change', carregarProfessores);

$('formProfessor').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('professores').insert([{
        nome: $('profNome').value.trim(), tipo_vinculo: $('profTipo').value, escola_id: $('profEscola').value }]);
    if (error) return mostrarToast(error.message, 'error');
    $('profNome').value = ''; mostrarToast('Professor cadastrado!'); carregarProfessores();
});

// Desativa (mantém o histórico dos registros)
window.desativar = async (id, recarregar) => {
    if (!confirm('Desativar este professor? O histórico é mantido.')) return;
    const { error } = await window.supabase.from('professores').update({ ativo: false }).eq('id', id);
    if (error) return mostrarToast(error.message, 'error');
    recarregar();
};

// ===== MOTIVOS DE FALTA =====
async function carregarMotivos() {
    const { data } = await window.supabase.from('motivos_ausencia').select('*').order('nome');
    $('tabelaMotivos').querySelector('tbody').innerHTML = (data || []).map(m => `
        <tr><td style="${m.ativo ? '' : 'color:#a0aec0;text-decoration:line-through'}">${esc(m.nome)}</td>
        <td style="text-align:right"><button class="btn-secondary" onclick="alternarMotivo(${m.id}, ${!m.ativo})">${m.ativo ? 'Desativar' : 'Reativar'}</button></td></tr>`).join('');
}

$('formMotivo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('motivos_ausencia').insert([{ nome: $('motivoNome').value.trim() }]);
    if (error) return mostrarToast(error.code === '23505' ? 'Motivo já existe.' : error.message, 'error');
    e.target.reset(); mostrarToast('Motivo adicionado!'); carregarMotivos();
});

window.alternarMotivo = async (id, ativo) => {
    await window.supabase.from('motivos_ausencia').update({ ativo }).eq('id', id);
    carregarMotivos();
};