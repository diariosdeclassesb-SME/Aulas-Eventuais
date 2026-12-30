// ficha100.js: liga a ficha ao banco
const db = () => window.supabase;
const SIGLAS = { 'S.O.L.': 'SOL', 'Injustificada': 'FI' };
let aus = {}, periodos = [], admin = false, escolaId = null, fechada = false;

$('barra').insertAdjacentHTML('afterbegin', `
 <button id="voltar">Voltar</button>
 <label>Professor <select id="prof"><option value="">Selecione...</option></select></label>`);
$('barra').insertAdjacentHTML('beforeend', `
 <button id="salvar">Salvar</button><button id="fechar">Fechar ficha do ano</button>
 <button id="desfazer">Desfazer ajustes nos dias</button>
 <label id="boxCal" hidden style="width:100%">Férias e recessos do ano (início fim código; ...) <input id="cal" style="width:60%"> <button id="salvarCal">Salvar calendário e limite</button></label>
 <b id="status" style="width:100%"></b>`);

// Ordem: ajuste manual, ausência registrada, calendário
padrao = (a, m, d) => {
  const k = chave(a, m, d);
  return aus[k] ?? periodos.find(p => k >= p[0] && k <= p[1])?.[2] ?? 'C';
};

const campos = () => [...document.querySelectorAll('[data-k]'), efet];
const caixas = () => [...document.querySelectorAll('input[type=checkbox]')];
const IDS = ['atu', 'fun', 'p0', 'p1', 'p2', 'p3', 'q0', 'q1', 'q2', 'q3', 'cur', 'horas'];
const todasDatas = () => meses().flatMap(({ m, a }) =>
  [...Array(new Date(a, m, 0).getDate())].map((_, i) => [a, m, i + 1]));
const num = id => parseFloat($(id).value) || 0;
const resultado = () => ({
  atu: num('atu'), fun: num('fun') + total * 0.05,
  tit: TIT.map((t, i) => Math.min(num('p' + i) + num('q' + i), t[2])),
  cur: num('cur') + Math.min(num('horas'), num('limite')) * 0.01
});
const ler = async (ano, prof) => (await db().from('ficha100').select('*')
  .eq('professor_id', prof).eq('ano', ano).maybeSingle().throwOnError()).data;

async function config() {
  const ano = +$('ano').value;
  const { data } = await db().from('ficha100_config').select('*').in('ano', [ano - 1, ano]).throwOnError();
  const atual = data.find(c => c.ano === ano);
  $('limite').value = atual?.limite_horas ?? 800;
  $('cal').value = atual?.periodos ?? '';
  periodos = data.flatMap(c => c.periodos.split(';').map(p => p.trim().split(/\s+/)).filter(p => p.length === 3));
}

let pedido = 0;
async function carregar() {
  const vez = ++pedido, prof = +$('prof').value, ano = +$('ano').value;
  $('salvar').disabled = $('fechar').disabled = true;
  dias = {}; aus = {}; obsManual = false; fechada = false;
  campos().forEach(i => i.value = i.dataset.k === 'categoria' ? 'Efetivo' : '');
  caixas().forEach(c => c.checked = false);
  try {
    await config();
    montarPontos(); grade(); resumo();
    if (!prof) return;
    const [atual, ant, p, a] = await Promise.all([
      ler(ano, prof), ler(ano - 1, prof),
      db().from('professores').select('nome, professor_disciplinas(disciplinas(nome)), professor_escolas(sede, escolas(nome))').eq('id', prof).single().throwOnError(),
      db().rpc('rpc_ficha_ausencias', { p_prof: prof, p_ini: `${ano - 1}-11-01`, p_fim: `${ano}-10-31` }).throwOnError()
    ]);
    if (vez !== pedido) return; // o usuário já trocou de professor
    fechada = !!atual?.fechada;

    a.data.forEach(x => {
      const s = x.motivo.split(/\s+[-–]\s+/)[0].trim(), c = SIGLAS[s] ?? s;
      for (let d = new Date(x.data_inicio + 'T12:00'); d <= new Date(x.data_fim + 'T12:00'); d.setDate(d.getDate() + 1))
        aus[d.toLocaleDateString('en-CA')] = CODS.includes(c) || c === 'LCE' ? c : '?';
    });

    const salvo = atual?.dados ?? {}, base = atual?.dados ?? ant?.dados ?? {};
    campos().forEach((i, n) => i.value = base.campos?.[n] ?? i.value);
    caixas().forEach((c, n) => c.checked = !!base.caixas?.[n]);
    document.querySelector('[data-k=nome]').value = p.data.nome;
    const disc = document.querySelector('[data-k=disc]');
    disc.value ||= p.data.professor_disciplinas.map(d => d.disciplinas?.nome).join(', ');
    const sede = p.data.professor_escolas.find(e => e.sede) ?? p.data.professor_escolas[0];
    $('escola').value = salvo.escola ?? sede?.escolas?.nome ?? '';

    dias = { ...(fechada ? salvo.snap : salvo.dias) };
    obsManual = salvo.obs != null;
    if (salvo.entradas) IDS.forEach((id, n) => $(id).value = salvo.entradas[n]);
    // Saldo do ano anterior: vem da ficha fechada e fica travado
    const r = ant?.fechada && ant.dados.resultado;
    if (r && !fechada) {
      $('atu').value = r.atu; $('fun').value = +r.fun.toFixed(2); $('cur').value = +r.cur.toFixed(2);
      r.tit.forEach((v, i) => $('p' + i).value = v);
    }
    if (r) ['atu', 'fun', 'cur', 'p0', 'p1', 'p2', 'p3'].forEach(id => $(id).readOnly = true);
    if (fechada) $('limite').value = salvo.limite;

    grade();
    if (obsManual) $('obs').value = salvo.obs;
    resumo();
    if (salvo.efet) efet.value = salvo.efet;

    const avisos = [fechada ? 'Ficha fechada.' : ''];
    if (!r) avisos.push(`A ficha de ${ano - 1} não está fechada no sistema: informe o saldo anterior.`);
    if (Object.values(aus).includes('?')) avisos.push('Há dias com "?" (motivo sem código). Clique neles e escolha o código.');
    $('status').textContent = avisos.join(' ');
    $('salvar').disabled = fechada;
    $('fechar').disabled = fechada && !admin;
    $('fechar').textContent = fechada ? 'Reabrir ficha' : 'Fechar ficha do ano';
  } catch (e) {
    $('status').textContent = 'Erro ao carregar: ' + e.message;
  } finally {
    const trava = fechada;
    $('grade').style.pointerEvents = trava ? 'none' : '';
    document.querySelectorAll('.folha input, .folha textarea').forEach(i => i.disabled = trava);
    $('limite').disabled = !admin || trava;
  }
}

async function salvar(fechar) {
  const prof = +$('prof').value, ano = +$('ano').value;
  const snap = Object.fromEntries(todasDatas().map(([a, m, d]) => [chave(a, m, d), dias[chave(a, m, d)] ?? padrao(a, m, d)]));
  if (fechar && Object.values(snap).includes('?')) return alert('Corrija os dias com "?" antes de fechar.');
  if (fechar && !confirm(`Fechar a ficha de ${ano}? Só o administrador poderá reabrir.`)) return;
  const dados = {
    campos: campos().map(i => i.value), efet: efet.value, caixas: caixas().map(c => c.checked),
    escola: $('escola').value, dias, snap, obs: obsManual ? $('obs').value : null,
    entradas: IDS.map(id => $(id).value), limite: num('limite'), resultado: resultado()
  };
  const { error } = await db().from('ficha100').upsert({ professor_id: prof, ano, dados, fechada: fechar });
  if (error) return alert('Não foi possível salvar: ' + error.message);
  await carregar();
  if (!fechar) $('status').textContent = 'Ficha salva. ' + $('status').textContent;
}

async function iniciar() {
  const user = await verificarAutenticacao();
  if (!user) return;
  const perfil = await obterPerfil(user.id);
  if (!perfil) return;
  admin = perfil.tipo === 'admin';
  escolaId = perfil.escola_id;
  $('boxCal').hidden = !admin;
  let q = db().from('professores')
    .select(admin ? 'id, nome' : 'id, nome, professor_escolas!inner(escola_id, sede)')
    .eq('tipo_vinculo', 'efetivo').eq('ativo', true).order('nome');
  if (!admin) q = q.eq('professor_escolas.escola_id', escolaId);
  const { data, error } = await q;
  if (error) return alert(error.message);
  data.forEach(p => $('prof').add(new Option(p.nome, p.id)));
  carregar();
}

$('voltar').onclick = () => location.href = admin ? 'dashboard-admin.html' : 'dashboard-escola.html';
$('prof').onchange = carregar;
$('ano').addEventListener('change', carregar);
$('salvar').onclick = () => salvar(false);
$('desfazer').onclick = () => { if (!fechada) { dias = {}; grade(); } };
$('fechar').onclick = async () => {
  if (!fechada) return salvar(true);
  const { error } = await db().from('ficha100').update({ fechada: false })
    .eq('professor_id', +$('prof').value).eq('ano', +$('ano').value);
  if (error) return alert(error.message);
  carregar();
};
$('salvarCal').onclick = async () => {
  const { error } = await db().from('ficha100_config')
    .upsert({ ano: +$('ano').value, limite_horas: num('limite'), periodos: $('cal').value });
  if (error) return alert(error.message);
  carregar();
};
iniciar();
