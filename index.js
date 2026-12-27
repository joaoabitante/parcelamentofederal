(function () {
'use strict';

/* =====================================================================
 * elisaofiscal.tax — aplicação principal
 * Privacidade por design:
 *   - nenhuma requisição de rede (não há fetch/XMLHttpRequest/sendBeacon);
 *   - localStorage guarda APENAS preferências de interface (tema e último
 *     módulo aberto) — nunca valores, datas ou qualquer dado da simulação;
 *   - todo conteúdo dinâmico é inserido via textContent/createElement
 *     (nunca innerHTML com dado do usuário) para eliminar XSS.
 * Dinheiro é tratado em CENTAVOS (inteiros) para evitar erro de ponto
 * flutuante; percentuais só viram centavos com Math.round no final.
 * ===================================================================== */

const APP_VERSAO = '1.3.3';
const CHAVE_TEMA = 'elisao.tema';
const CHAVE_ULTIMO = 'elisao.ultimo-modulo';
const CHANGELOG = [
  {
    versao: '1.3.3', data: '2026-07-10', itens: [
      'Página Sobre (give first): quem é João Carlos Bueno Abitante, com link para joao.abitante.net.',
    ]
  },
  {
    versao: '1.3.2', data: '2026-07-10', itens: [
      'SEO: title/description, Open Graph com imagem, JSON-LD (WebSite, SoftwareApplication, FAQPage), FAQ e conteúdo indexável no HTML.',
    ]
  },
  {
    versao: '1.3.1', data: '2026-07-10', itens: [
      'Identidade visual: logo SVG no cabeçalho (ícone de parcelas + wordmark) e favicon embutido.',
    ]
  },
  {
    versao: '1.3.0', data: '2026-07-10', itens: [
      'Simples Nacional e MEI separados, com parcelamento e reparcelamento (1ª parcela 10% ou 20% da consolidada — manuais RFB).',
      'Multa de consolidação no teto de 20% para SN/MEI (art. 53 Res. CGSN 140/2018); mín. 2 e máx. 60 parcelas.',
      'SEO (Open Graph, JSON-LD, canonical) e UI/UX: intro, filtros por grupo e cartões com regras visíveis.'
    ]
  },
  {
    versao: '1.2.0', data: '2026-07-10', itens: [
      'Novo módulo: Transação PGFN por adesão — entrada (%), desconto sobre encargos com teto por perfil e saldo em até 60× (simulação genérica de editais).',
      'Comparar até 3 simulações na mesma sessão (memória do navegador, sem gravar em disco).',
      'Marca e título alinhados a parcelamento.contbit.tax.'
    ]
  },
  {
    versao: '1.1.0', data: '2026-07-10', itens: [
      'Tabela SELIC agora é oficial (Banco Central, série SGS 4390) e se atualiza sozinha todo mês via GitHub Actions — o site continua 100% estático e anônimo.',
      'Histórico completo desde janeiro/1995: débitos antigos deixam de usar projeção no passado.'
    ]
  },
  {
    versao: '1.0.1', data: '2026-07-10', itens: [
      'Publicação: projeto parcelamentofederal no GitHub, site em parcelamento.contbit.tax (Cloudflare).'
    ]
  },
  {
    versao: '1.0.0', data: '2026-07-10', itens: [
      'Primeira versão: módulos Regularize/PGFN, e-CAC, Simples Nacional, Lucro Presumido e IRPF.',
      'Cálculo de multa de mora (0,33%/dia, teto 20%) e juros SELIC com tabela local editável.',
      'Comparativo entre quantidades de parcelas e exportação por impressão local.'
    ]
  }
];

const $ = (sel, ctx) => (ctx || document).querySelector(sel);

/** Cria elemento com atributos e filhos — dados do usuário sempre viram
 *  nós de texto (textContent), nunca HTML. */
function el(tag, attrs, ...filhos) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    n.append(f instanceof Node ? f : String(f));
  }
  return n;
}

/* ---------------- dinheiro (centavos inteiros) ---------------- */
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
function dinheiro(centavos) { return fmtBRL.format(centavos / 100); }

/** "1.234,56" | "1234,56" | "1234.56" | "R$ 1.234,56" → centavos (int) ou null */
function parseDinheiro(texto) {
  if (typeof texto !== 'string') return null;
  let s = texto.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!s) return null;
  // Valide os grupos antes de remover pontos para não alterar um valor malformado.
  if (/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (!/^\d+\.\d{1,2}$/.test(s)) {
    return null;
  }
  const centavos = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(centavos) || centavos < 0) return null;
  return centavos;
}

function pct(v) {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}

/* ---------------- datas ---------------- */
function parseDataInput(valor) { // "AAAA-MM-DD" do <input type=date>
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor || '');
  if (!m) return null;
  const d = { ano: +m[1], mes: +m[2], dia: +m[3] };
  const teste = new Date(Date.UTC(d.ano, d.mes - 1, d.dia));
  if (teste.getUTCFullYear() !== d.ano || teste.getUTCMonth() !== d.mes - 1 || teste.getUTCDate() !== d.dia) return null;
  if (d.ano < 1995 || d.ano > 2100) return null; // SELIC como juros de tributo existe desde 1995
  return d;
}
function hojeISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function rotuloMes(ym) { return NOMES_MES[ym.mes - 1] + '/' + ym.ano; }
function dataBR(d) {
  return String(d.dia).padStart(2, '0') + '/' + String(d.mes).padStart(2, '0') + '/' + d.ano;
}
function antes(a, b) { // a < b ?
  return Date.UTC(a.ano, a.mes - 1, a.dia) < Date.UTC(b.ano, b.mes - 1, b.dia);
}

/* =====================================================================
 * MOTOR DE CÁLCULO (compartilhado pelos 5 módulos)
 * ===================================================================== */

/**
 * @returns {{erros:string[], avisos:string[], breakdown:Array, consolidado:number,
 *            parcelas:Array, totalPago:number, jurosParcelamento:number,
 *            projecaoMeses:number}|{erros:string[]}}
 */
function calcular(mod, entradas, nParcelas) {
  const erros = [];
  const avisos = [];
  const { valorCentavos, venc, ref, multaPercent, extras, perfil } = entradas;
  const nEntrada = Number.isInteger(entradas.nEntrada) ? entradas.nEntrada : 1;
  const entradaPct = Number.isFinite(entradas.entradaPct) ? entradas.entradaPct : 0;
  const descontoPct = Number.isFinite(entradas.descontoPct) ? entradas.descontoPct : 0;

  // ---- validações de entrada (segurança: nada de NaN/negativo/overflow) ----
  if (valorCentavos === null || !Number.isSafeInteger(valorCentavos)) {
    erros.push('Informe um valor de débito válido (ex.: 12.345,67).');
  } else if (valorCentavos <= 0) {
    erros.push('O valor do débito precisa ser maior que zero.');
  } else if (valorCentavos > 1e13) { // R$ 100 bilhões: limite de sanidade
    erros.push('Valor acima do limite de simulação (R$ 100 bilhões).');
  }
  if (!venc) erros.push('Informe uma data de vencimento válida.');
  if (mod.usaReferencia !== false && !ref) erros.push('Informe uma data de referência válida.');
  if (!Number.isInteger(nParcelas) || nParcelas < 1) {
    erros.push('O número de parcelas precisa ser um inteiro maior ou igual a 1.');
  } else if (nParcelas > mod.maxParcelas) {
    erros.push('Esta modalidade permite no máximo ' + mod.maxParcelas + ' parcelas (teto legal).');
  }
  if (mod.moraAplicavel && (!Number.isFinite(multaPercent) || multaPercent < 0 || multaPercent > 20)) {
    erros.push('A multa de mora deve estar entre 0% e 20% (teto do art. 61 da Lei 9.430/96).');
  }
  if (venc && ref && mod.moraAplicavel && antes(ref, venc)) {
    erros.push('A data de referência não pode ser anterior ao vencimento. Para débito ainda não vencido não há multa/juros de mora.');
  }
  if (mod.modoTransacao) {
    if (!Number.isFinite(entradaPct) || entradaPct < 0 || entradaPct > 100) {
      erros.push('A entrada (%) deve estar entre 0 e 100.');
    }
    if (!Number.isFinite(descontoPct) || descontoPct < 0 || descontoPct > 100) {
      erros.push('O desconto sobre encargos (%) deve estar entre 0 e 100.');
    }
  }
  if (erros.length) return { erros };

  const dataConsolidacao = mod.usaReferencia === false ? venc : ref;
  const ymVenc = { ano: venc.ano, mes: venc.mes };
  const ymRef = { ano: dataConsolidacao.ano, mes: dataConsolidacao.mes };
  const perfilObj = mod.perfis.find(p => p.id === perfil) || mod.perfis[0];
  const minimo = perfilObj.parcelaMinimaCentavos;

  // ---- consolidação: principal + multa + juros (+ acréscimos do módulo) ----
  let projecaoMeses = 0;
  const principal = valorCentavos;
  const multaC = mod.moraAplicavel ? Math.round(principal * multaPercent / 100) : 0;
  let jurosPercent = 0;
  if (mod.moraAplicavel) {
    const j = window.CalcSelic.jurosMoraPercent(ymVenc, ymRef);
    jurosPercent = j.percent;
    projecaoMeses = Math.max(projecaoMeses, j.mesesProjetados);
  }
  const jurosC = Math.round(principal * jurosPercent / 100);
  const subtotal = principal + multaC + jurosC;

  const breakdown = [
    { rotulo: 'Valor original do débito', valor: principal },
    { rotulo: 'Multa de mora (' + pct(mod.moraAplicavel ? multaPercent : 0) + ')', valor: multaC },
    { rotulo: 'Juros SELIC até a consolidação (' + pct(jurosPercent) + ')', valor: jurosC }
  ];

  let extrasTotal = 0;
  let consolidadoBruto = subtotal;
  for (const campo of (mod.camposExtras || [])) {
    const v = extras[campo.id];
    if (!Number.isFinite(v) || v < campo.min || v > campo.max) {
      return { erros: ['O campo "' + campo.label + '" deve estar entre ' + campo.min + ' e ' + campo.max + '.'] };
    }
    // acréscimos do módulo (ex.: encargo legal) incidem sobre o subtotal
    const extraC = Math.round(subtotal * v / 100);
    extrasTotal += extraC;
    consolidadoBruto += extraC;
    breakdown.push({ rotulo: campo.label.replace(' (%)', '') + ' (' + pct(v) + ')', valor: extraC });
  }

  let consolidado = consolidadoBruto;
  let entradaTotal = 0;
  let descontoAplicado = 0;
  let saldoParcelar = consolidadoBruto;
  let parcelasEntrada = [];
  let metaTransacao = null;
  let metaReparcel = null;
  let primeiraEspecialCentavos = 0;

  // ---- Reparcelamento SN/MEI (Manual RFB): 1ª parcela 10% ou 20% da consolidada ----
  const isReparcel = !!(mod.modoReparcelamento && entradas.reparcelar);
  const reparcelPct = entradas.reparcelPct === 20 ? 20 : 10;
  if (isReparcel) {
    if (!Number.isInteger(nParcelas) || nParcelas < (mod.minParcelas || 2)) {
      return { erros: ['Reparcelamento exige no mínimo ' + (mod.minParcelas || 2) + ' parcelas (Manual RFB / CGSN).'] };
    }
    primeiraEspecialCentavos = Math.round(consolidadoBruto * reparcelPct / 100);
    if (primeiraEspecialCentavos < minimo) primeiraEspecialCentavos = minimo;
    if (primeiraEspecialCentavos >= consolidadoBruto) {
      return {
        erros: ['A 1ª parcela do reparcelamento (' + pct(reparcelPct) + ' / mín. ' + dinheiro(minimo) +
          ') fica igual ou maior que a dívida consolidada. Use menos percentual ou parcelamento ordinário.']
      };
    }
    saldoParcelar = consolidadoBruto - primeiraEspecialCentavos;
    const nRestantes = nParcelas - 1;
    if (nRestantes < 1) {
      return { erros: ['Informe ao menos 2 parcelas no reparcelamento (a 1ª é a de 10% ou 20%).'] };
    }
    const baseRest = Math.floor(saldoParcelar / nRestantes);
    if (baseRest < minimo) {
      const nMaxRest = Math.max(1, Math.floor(saldoParcelar / minimo));
      return {
        erros: ['Após a 1ª parcela de ' + dinheiro(primeiraEspecialCentavos) + ', o saldo não cabe em ' +
          nRestantes + ' prestações com mínimo de ' + dinheiro(minimo) +
          '. Máximo total aproximado: ' + (nMaxRest + 1) + ' parcelas (1ª especial + ' + nMaxRest + ').']
      };
    }
    breakdown.push({
      rotulo: '1ª parcela do reparcelamento (' + pct(reparcelPct) + ' da consolidada' +
        (primeiraEspecialCentavos === minimo ? ', piso da modalidade' : '') + ')',
      valor: primeiraEspecialCentavos
    });
    breakdown.push({ rotulo: 'Saldo a parcelar nas demais prestações', valor: saldoParcelar });
    metaReparcel = {
      pct: reparcelPct,
      primeira: primeiraEspecialCentavos,
      saldo: saldoParcelar,
      nRestantes
    };
    avisos.push(
      'Reparcelamento: deferimento condicionado ao pagamento da 1ª parcela de ' + pct(reparcelPct) +
      ' da dívida consolidada (Manual do Parcelamento RFB — 10% com um histórico anterior; 20% com mais de um).'
    );
  }

  // ---- Transação PGFN: entrada (sem desconto) + desconto sobre encargos + saldo ----
  if (mod.modoTransacao) {
    const maxEnt = perfilObj.maxParcelasEntrada || 6;
    if (!Number.isInteger(nEntrada) || nEntrada < 1 || nEntrada > maxEnt) {
      return { erros: ['As parcelas de entrada devem ser entre 1 e ' + maxEnt + ' para este perfil.'] };
    }
    const tetoPct = Number.isFinite(perfilObj.tetoDescontoDividaPct) ? perfilObj.tetoDescontoDividaPct : 65;
    const encargos = multaC + jurosC + extrasTotal;
    const tetoDesconto = Math.floor(consolidadoBruto * tetoPct / 100);
    descontoAplicado = Math.min(
      Math.round(encargos * descontoPct / 100),
      encargos,
      tetoDesconto
    );
    // entrada sobre consolidado SEM desconto (padrão dos editais)
    entradaTotal = Math.round(consolidadoBruto * entradaPct / 100);
    if (entradaTotal > consolidadoBruto - descontoAplicado) {
      entradaTotal = Math.max(0, consolidadoBruto - descontoAplicado);
    }
    saldoParcelar = consolidadoBruto - descontoAplicado - entradaTotal;
    if (saldoParcelar < 0) saldoParcelar = 0;

    breakdown.push({ rotulo: 'Desconto sobre encargos (limitado ao teto de ' + pct(tetoPct) + ' da dívida)', valor: -descontoAplicado });
    breakdown.push({ rotulo: 'Entrada (' + pct(entradaPct) + ' sobre consolidado sem desconto)', valor: entradaTotal });
    breakdown.push({ rotulo: 'Saldo a parcelar após entrada e desconto', valor: saldoParcelar });

    consolidado = consolidadoBruto - descontoAplicado; // valor da dívida após desconto (entrada + saldo)

    // entrada em N prestações (sem SELIC adicional nas cotas de entrada — simplificação documentada)
    if (entradaTotal > 0) {
      const baseE = Math.floor(entradaTotal / nEntrada);
      let restE = entradaTotal;
      for (let k = 1; k <= nEntrada; k++) {
        const base = (k === nEntrada) ? restE : baseE;
        restE -= base;
        const jp = window.CalcSelic.jurosParcelaPercent(ymRef, k);
        projecaoMeses = Math.max(projecaoMeses, jp.mesesProjetados);
        // entrada: valor nominal da cota (sem juros SELIC embutidos — editais cobram atualização própria)
        parcelasEntrada.push({
          k: k, mes: jp.mesPagamento, jurosPercent: 0, valor: base, saldoApos: restE, tipo: 'entrada'
        });
      }
      avisos.push('Parcelas de entrada sem SELIC embutida nesta simulação (valor nominal da entrada). A PGFN pode atualizar valores na adesão — confira o edital.');
    }

    metaTransacao = {
      consolidadoBruto, descontoAplicado, entradaTotal, saldoParcelar,
      entradaPct, descontoPct, nEntrada, tetoPct, encargos
    };

    if (descontoAplicado === tetoDesconto && descontoPct > 0) {
      avisos.push('Desconto limitado ao teto de ' + pct(tetoPct) + ' do valor total da dívida para este perfil (regra típica dos editais).');
    }
  }

  // ---- regras de piso da modalidade (sobre o valor que vira prestação ordinária) ----
  const valorParaParcelas = (mod.modoTransacao || isReparcel) ? saldoParcelar : consolidado;
  const nParaBase = isReparcel ? (nParcelas - 1) : nParcelas;

  if (mod.modoTransacao && valorParaParcelas === 0 && nParcelas > 1) {
    nParcelas = 1;
  }

  // parcelamento ordinário SN/MEI: mínimo de 2 parcelas (manuais RFB)
  if (!mod.modoTransacao && !isReparcel && mod.minParcelas && nParcelas < mod.minParcelas) {
    return { erros: ['Esta modalidade exige no mínimo ' + mod.minParcelas + ' parcelas (Manual RFB / CGSN).'] };
  }

  const baseParcela = valorParaParcelas === 0 ? 0 : Math.floor(valorParaParcelas / Math.max(1, nParaBase));
  if (valorParaParcelas > 0 && baseParcela < minimo) {
    const nMax = Math.max(1, Math.floor(valorParaParcelas / minimo));
    const rotuloN = isReparcel ? ('prestações do saldo (além da 1ª de ' + pct(reparcelPct) + ')') : 'parcelas';
    return {
      erros: ['Com o saldo atual, cada uma das ' + rotuloN + ' ficaria abaixo do mínimo de ' + dinheiro(minimo) +
        ' para ' + perfilObj.label + '. Máximo possível no saldo: ' + nMax +
        (isReparcel ? ' (+ 1ª especial)' : '') + '.']
    };
  }
  if (mod.valorMinimoParcelamentoCentavos && consolidado < mod.valorMinimoParcelamentoCentavos && nParcelas > 1) {
    return {
      erros: ['Imposto menor que ' + dinheiro(mod.valorMinimoParcelamentoCentavos) +
        ' deve ser pago em quota única (selecione 1 parcela).']
    };
  }

  // ---- prestações: base fixa + SELIC (Lei 10.522/2002, art. 13, § único) ----
  // Transação: saldo após entrada. Reparcelamento: 1ª especial + saldo.
  const offsetMes = mod.modoTransacao ? nEntrada : 0;
  const parcelas = [];
  let totalSaldoPago = 0;
  let totalPrimeiraReparcel = 0;

  if (isReparcel) {
    const jp1 = window.CalcSelic.jurosParcelaPercent(ymRef, 1);
    projecaoMeses = Math.max(projecaoMeses, jp1.mesesProjetados);
    // 1ª do reparcelamento: valor fixo (10%/20%), sem SELIC adicional na simulação
    totalPrimeiraReparcel = primeiraEspecialCentavos;
    parcelas.push({
      k: 1, mes: jp1.mesPagamento, jurosPercent: 0,
      valor: primeiraEspecialCentavos,
      saldoApos: saldoParcelar,
      tipo: 'reparcel-entrada'
    });
    let saldo = saldoParcelar;
    const nRest = nParcelas - 1;
    const baseR = Math.floor(saldo / nRest);
    for (let i = 1; i <= nRest; i++) {
      const k = i + 1;
      const base = (i === nRest) ? saldo : baseR;
      const jp = window.CalcSelic.jurosParcelaPercent(ymRef, k);
      projecaoMeses = Math.max(projecaoMeses, jp.mesesProjetados);
      const valor = base + Math.round(base * jp.percent / 100);
      totalSaldoPago += valor;
      saldo -= base;
      parcelas.push({ k, mes: jp.mesPagamento, jurosPercent: jp.percent, valor, saldoApos: saldo, tipo: 'saldo' });
    }
  } else if (valorParaParcelas === 0) {
    // nada
  } else {
    let saldo = valorParaParcelas;
    for (let k = 1; k <= nParcelas; k++) {
      const base = (k === nParcelas) ? saldo : baseParcela;
      const jp = window.CalcSelic.jurosParcelaPercent(ymRef, k + offsetMes);
      projecaoMeses = Math.max(projecaoMeses, jp.mesesProjetados);
      const valor = base + Math.round(base * jp.percent / 100);
      totalSaldoPago += valor;
      saldo -= base;
      parcelas.push({ k, mes: jp.mesPagamento, jurosPercent: jp.percent, valor, saldoApos: saldo, tipo: 'saldo' });
    }
  }

  const totalEntradaPago = parcelasEntrada.reduce((s, p) => s + p.valor, 0);
  const totalPago = totalEntradaPago + totalSaldoPago + totalPrimeiraReparcel;
  const baseSemJurosParcel = mod.modoTransacao
    ? (entradaTotal + valorParaParcelas)
    : (isReparcel ? consolidadoBruto : consolidado);
  const jurosParcelamento = totalPago - baseSemJurosParcel;

  // ---- avisos ----
  for (const a of (mod.avisosFixos || [])) avisos.push(a);
  if (projecaoMeses > 0) {
    const u = window.CalcSelic.ultimaConhecida();
    avisos.push('Projeção: ' + projecaoMeses + ' mês(es) sem taxa na tabela local foram estimados com a última SELIC conhecida (' +
      pct(u ? u.taxa : 0) + '). Os valores reais dependerão da SELIC futura.');
  }
  if (mod.moraAplicavel && multaPercent >= 20) {
    avisos.push('Multa de mora no teto legal de 20% (art. 61, § 2º, Lei 9.430/96).');
  }
  const meta = window.SELIC_TABELA.meta;
  avisos.push('Tabela SELIC local atualizada em ' + meta.atualizadoEm + ' — confira sempre a taxa vigente no site do Banco Central.');

  return {
    erros: [], avisos, breakdown,
    consolidado: mod.modoTransacao ? consolidado : consolidadoBruto,
    consolidadoBruto,
    parcelas, parcelasEntrada, totalPago, jurosParcelamento, projecaoMeses,
    minimoParcela: minimo, perfilLabel: perfilObj.label,
    metaTransacao, metaReparcel,
    entradaTotal, descontoAplicado, saldoParcelar: valorParaParcelas,
    isReparcel, reparcelPct: isReparcel ? reparcelPct : 0
  };
}

/* =====================================================================
 * INTERFACE — wizard de 3 etapas
 * ===================================================================== */
const MODULOS = window.ELISAO_MODULOS || [];
const estado = { modulo: null, multaEditada: false, ultimoResultado: null, comparacoes: [] };

function irParaEtapa(n, focar = true) {
  for (const i of [1, 2, 3]) {
    const sec = $('#etapa-' + i);
    sec.hidden = (i !== n);
    const passo = $('#passo-' + i);
    if (i === n) passo.setAttribute('aria-current', 'step');
    else passo.removeAttribute('aria-current');
  }
  const alvo = $('#etapa-' + n).querySelector('h1');
  if (focar && alvo) { alvo.setAttribute('tabindex', '-1'); alvo.focus(); }
  window.scrollTo({ top: 0 });
}

/* ---------- etapa 1: cartões de módulo ---------- */
function grupoDoModulo(mod) {
  if (mod.grupo) return mod.grupo;
  if (mod.id === 'regularize' || mod.id === 'transacao-pgfn') return 'pgfn';
  if (mod.id === 'simples' || mod.id === 'mei') return 'simples';
  if (mod.id === 'irpf') return 'pf';
  return 'rfb';
}

const ROTULOS_GRUPO = {
  simples: 'Simples Nacional & MEI',
  pgfn: 'Dívida ativa · PGFN',
  rfb: 'Receita Federal · e-CAC',
  pf: 'Pessoa física'
};

const taxasLocais = window.SELIC_TABELA?.taxas || {};
const mesLocal = Object.keys(taxasLocais).sort().pop();
if (mesLocal) {
  $('#taxa-atual').textContent = taxasLocais[mesLocal].toLocaleString('pt-BR', {minimumFractionDigits:2}) + '%';
  $('#mes-atual').textContent = mesLocal.split('-').reverse().join('/') + ' · BCB 4390';
}
let filtroAtivo = 'todos';

function montarCartoes() {
  const lista = $('#lista-modulos');
  lista.textContent = '';
  let ultimo = null;
  try { ultimo = localStorage.getItem(CHAVE_ULTIMO); } catch (e) { /* sem localStorage */ }
  const ordem = ['simples', 'pgfn', 'rfb', 'pf'];
  const porGrupo = {};
  for (const mod of MODULOS) {
    const g = grupoDoModulo(mod);
    if (filtroAtivo !== 'todos' && g !== filtroAtivo) continue;
    (porGrupo[g] = porGrupo[g] || []).push(mod);
  }
  for (const g of ordem) {
    const mods = porGrupo[g];
    if (!mods || !mods.length) continue;
    if (filtroAtivo === 'todos') lista.append(el('div', { class: 'grupo-titulo' }, ROTULOS_GRUPO[g] || g));
    for (const mod of mods) {
      const meta = [];
      if (mod.minParcelas) meta.push(mod.minParcelas + '–' + mod.maxParcelas + '×');
      else meta.push('até ' + mod.maxParcelas + '×');
      if (mod.perfis && mod.perfis.length) {
        const minimos = new Set(mod.perfis.map(p => p.parcelaMinimaCentavos));
        meta.push(minimos.size > 1 ? 'mínimo por perfil' : 'mín. ' + dinheiro(mod.perfis[0].parcelaMinimaCentavos));
      }
      if (mod.modoReparcelamento) meta.push('reparcelamento');
      const btn = el('button', {
        type: 'button', class: 'cartao-modulo',
        'data-grupo': grupoDoModulo(mod),
        onclick: () => abrirModulo(mod)
      },
        el('div', { class: 'nome' }, el('span', {'aria-hidden':'true'}, mod.icone + ' '), mod.nome,
          (ultimo === mod.id) ? el('span', { class: 'badge-ultimo' }, 'último usado') : null),
        el('div', { class: 'desc' }, mod.descricao),
        el('div', { class: 'meta-regra' }, meta.join(' · '))
      );
      lista.append(btn);
    }
  }
}

document.querySelectorAll('.filtro-modulos [data-filtro]').forEach(btn => {
  btn.addEventListener('click', () => {
    filtroAtivo = btn.getAttribute('data-filtro') || 'todos';
    document.querySelectorAll('.filtro-modulos [data-filtro]').forEach(b => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    montarCartoes();
  });
});

/* ---------- etapa 2: formulário dinâmico ---------- */
function abrirModulo(mod) {
  estado.modulo = mod;
  estado.multaEditada = false;
  try { localStorage.setItem(CHAVE_ULTIMO, mod.id); } catch (e) { /* preferência opcional */ }

  $('#titulo-etapa-2').textContent = mod.icone + ' ' + mod.nome + ' — dados do débito';
  const campos = $('#form-campos');
  campos.textContent = '';

  // perfil (PF/PJ/MEI…)
  if (mod.perfis.length > 1) {
    campos.append(el('fieldset', null,
      el('legend', null, 'Perfil do contribuinte'),
      el('div', { class: 'grupo-radios' },
        mod.perfis.map((p, i) => el('label', null,
          el('input', { type: 'radio', name: 'perfil', value: p.id, checked: i === 0 ? '' : null }),
          p.label + ' (parcela mínima ' + dinheiro(p.parcelaMinimaCentavos) + ')'
        ))
      )
    ));
  }

  campos.append(el('div', { class: 'campo' },
    el('label', { for: 'f-valor' }, 'Valor original do débito (R$)',
      el('span', { class: 'ajuda' }, 'Sem multa e sem juros — os acréscimos são calculados pela ferramenta.')),
    el('input', { id: 'f-valor', type: 'text', inputmode: 'decimal', placeholder: 'ex.: 12.345,67', autocomplete: 'off' })
  ));

  campos.append(el('div', { class: 'campo' },
    el('label', { for: 'f-venc' }, mod.labelVencimento || 'Data de vencimento original'),
    el('input', { id: 'f-venc', type: 'date' })
  ));

  if (mod.usaReferencia !== false) {
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-ref' }, 'Data de referência do cálculo',
        el('span', { class: 'ajuda' }, 'Data em que o parcelamento seria consolidado (hoje, por padrão).')),
      el('input', { id: 'f-ref', type: 'date', value: hojeISO() })
    ));
  }

  if (mod.modoReparcelamento) {
    campos.append(el('fieldset', null,
      el('legend', null, 'Tipo de pedido (RFB)'),
      el('div', { class: 'grupo-radios' },
        el('label', null,
          el('input', { type: 'radio', name: 'tipo-parc', value: 'ordinario', checked: '' }),
          'Parcelamento ordinário (primeira vez / sem histórico especial)'
        ),
        el('label', null,
          el('input', { type: 'radio', name: 'tipo-parc', value: 'reparcel-10' }),
          'Reparcelamento — 1ª parcela 10% (um parcelamento anterior)'
        ),
        el('label', null,
          el('input', { type: 'radio', name: 'tipo-parc', value: 'reparcel-20' }),
          'Reparcelamento — 1ª parcela 20% (mais de um parcelamento anterior)'
        )
      ),
      el('p', { class: 'hint-box' },
        el('strong', null, 'Manuais RFB: '),
        'no reparcelamento a 1ª parcela é 10% ou 20% da dívida consolidada e não pode ser inferior ao mínimo da modalidade. O restante divide-se nas demais prestações (máx. 60 no total).'
      )
    ));
  }

  if (mod.modoTransacao) {
    const maxEnt0 = (mod.perfis[0] && mod.perfis[0].maxParcelasEntrada) || 6;
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-entrada-pct' }, 'Entrada sobre o consolidado (%)',
        el('span', { class: 'ajuda' }, mod.entrada.ajuda)),
      el('input', { id: 'f-entrada-pct', type: 'number', min: String(mod.entrada.min), max: String(mod.entrada.max), step: '0.01', value: String(mod.entrada.percentPadrao) })
    ));
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-entrada-n' }, 'Parcelas da entrada',
        el('span', { class: 'ajuda' }, 'Teto depende do perfil (ex.: 6× geral, 12× PF/MEI/ME/EPP). Máx. inicial: ' + maxEnt0 + '.')),
      el('input', { id: 'f-entrada-n', type: 'number', min: '1', max: String(maxEnt0), step: '1', value: '1' })
    ));
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-desconto-pct' }, 'Desconto sobre encargos (%)',
        el('span', { class: 'ajuda' }, mod.desconto.ajuda)),
      el('input', { id: 'f-desconto-pct', type: 'number', min: String(mod.desconto.min), max: String(mod.desconto.max), step: '0.01', value: String(mod.desconto.percentPadrao) })
    ));
  }

  const minP = mod.minParcelas || 1;
  const defP = Math.min(Math.max(12, minP), mod.maxParcelas);
  campos.append(el('div', { class: 'campo' },
    el('label', { for: 'f-parcelas' },
      mod.modoTransacao ? 'Parcelas do saldo (após entrada)' : 'Número de parcelas desejado',
      el('span', { class: 'ajuda' },
        'Limite: ' + minP + ' a ' + mod.maxParcelas +
        (mod.modoReparcelamento ? ' (no reparcelamento a 1ª conta no total).' : '.'))),
    el('input', {
      id: 'f-parcelas', type: 'number',
      min: String(minP), max: String(mod.maxParcelas), step: '1',
      value: String(defP)
    }),
    el('p', { class: 'sugestao-n', id: 'sugestao-parcelas', hidden: '' })
  ));

  if (mod.moraAplicavel) {
    const multaIni = (typeof mod.multaPadraoPercent === 'number') ? mod.multaPadraoPercent : 0;
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-multa' }, 'Multa de mora (%)',
        el('span', { class: 'ajuda', id: 'multa-sugestao' },
          mod.forcarMultaTeto
            ? 'SN/MEI: consolidação com multa no teto de 20% (art. 53 Res. CGSN 140/2018). Editável se o valor já vier consolidado.'
            : '')),
      el('input', {
        id: 'f-multa', type: 'number', min: '0', max: '20', step: '0.01',
        value: String(multaIni)
      })
    ));
    if (mod.forcarMultaTeto) estado.multaEditada = true; // não sobrescrever o teto 20% com 0,33%/dia
  }

  for (const extra of (mod.camposExtras || [])) {
    campos.append(el('div', { class: 'campo' },
      el('label', { for: 'f-extra-' + extra.id }, extra.label,
        el('span', { class: 'ajuda' }, extra.ajuda)),
      el('input', { id: 'f-extra-' + extra.id, type: 'number', min: String(extra.min), max: String(extra.max), step: '0.01', value: String(extra.padrao) })
    ));
  }

  campos.append(el('p', { class: 'bases-legais' }, 'Base legal desta modalidade:',
    el('ul', null, mod.basesLegais.map(b => el('li', null, b)))));

  // sugestão automática de multa (0,33%/dia, teto 20%) — editável pelo usuário
  if (mod.moraAplicavel && !mod.forcarMultaTeto) {
    const inputMulta = $('#f-multa');
    const atualizar = () => {
      const venc = parseDataInput($('#f-venc').value);
      const refEl = $('#f-ref');
      const ref = refEl ? parseDataInput(refEl.value) : venc;
      if (!venc || !ref) return;
      const sugerida = window.CalcMulta.multaMoraPercent(venc, ref);
      $('#multa-sugestao').textContent =
        'Sugerida: ' + pct(sugerida) + ' (0,33% por dia de atraso, teto 20% — art. 61, Lei 9.430/96). Você pode editar.';
      if (!estado.multaEditada) inputMulta.value = String(sugerida);
    };
    inputMulta.addEventListener('input', () => { estado.multaEditada = true; });
    $('#f-venc').addEventListener('change', atualizar);
    const refEl = $('#f-ref');
    if (refEl) refEl.addEventListener('change', atualizar);
  }

  // sugestão de nº máximo de parcelas pelo mínimo da modalidade
  const atualizarSugestaoN = () => {
    const elS = $('#sugestao-parcelas');
    if (!elS) return;
    const v = parseDinheiro($('#f-valor').value);
    const selecionado = document.querySelector('input[name="perfil"]:checked');
    const perfil = mod.perfis.find(p => p.id === selecionado?.value) || mod.perfis[0];
    const min = perfil?.parcelaMinimaCentavos;
    if (!v || !min) { elS.hidden = true; return; }
    // aproximação: só principal (sem mora) — orientação de teto
    const nMax = Math.min(mod.maxParcelas, Math.floor(v / min));
    elS.hidden = false;
    elS.textContent = nMax < (mod.minParcelas || 1)
      ? 'O principal não cobre o número mínimo de parcelas deste perfil. Confira o resultado após calcular.'
      : 'Orientação com base no principal, sem multa ou juros. Até ' + nMax +
        (nMax === 1 ? ' parcela' : ' parcelas') + ' com mínimo de ' + dinheiro(min) + ' por parcela.';
  };
  const valorEl = $('#f-valor');
  if (valorEl) valorEl.addEventListener('input', atualizarSugestaoN);
  document.querySelectorAll('input[name="perfil"]').forEach(r => r.addEventListener('change', atualizarSugestaoN));
  atualizarSugestaoN();

  // ajusta teto de parcelas de entrada ao trocar perfil (transação)
  if (mod.modoTransacao) {
    const syncEntrada = () => {
      const sel = document.querySelector('input[name="perfil"]:checked');
      const p = mod.perfis.find(x => x.id === (sel ? sel.value : mod.perfis[0].id)) || mod.perfis[0];
      const inp = $('#f-entrada-n');
      if (!inp) return;
      inp.max = String(p.maxParcelasEntrada || 6);
      if (Number(inp.value) > (p.maxParcelasEntrada || 6)) inp.value = String(p.maxParcelasEntrada || 6);
    };
    document.querySelectorAll('input[name="perfil"]').forEach(r => r.addEventListener('change', syncEntrada));
    syncEntrada();
  }

  $('#lista-erros').hidden = true;
  irParaEtapa(2);
}

function lerEntradas(mod) {
  const perfilSel = document.querySelector('input[name="perfil"]:checked');
  const extras = {};
  for (const extra of (mod.camposExtras || [])) {
    extras[extra.id] = Number($('#f-extra-' + extra.id).value);
  }
  const venc = parseDataInput($('#f-venc').value);
  const refEl = $('#f-ref');
  const out = {
    valorCentavos: parseDinheiro($('#f-valor').value),
    venc,
    ref: refEl ? parseDataInput(refEl.value) : venc,
    multaPercent: mod.moraAplicavel ? Number($('#f-multa').value) : 0,
    extras,
    perfil: perfilSel ? perfilSel.value : mod.perfis[0].id,
    entradaPct: 0,
    descontoPct: 0,
    nEntrada: 1
  };
  if (mod.modoTransacao) {
    out.entradaPct = Number($('#f-entrada-pct').value);
    out.descontoPct = Number($('#f-desconto-pct').value);
    out.nEntrada = Math.trunc(Number($('#f-entrada-n').value));
  }
  out.reparcelar = false;
  out.reparcelPct = 10;
  if (mod.modoReparcelamento) {
    const t = document.querySelector('input[name="tipo-parc"]:checked');
    const v = t ? t.value : 'ordinario';
    if (v === 'reparcel-10') { out.reparcelar = true; out.reparcelPct = 10; }
    if (v === 'reparcel-20') { out.reparcelar = true; out.reparcelPct = 20; }
  }
  return out;
}

/* ---------- etapa 3: resultado ---------- */
function linhaResumo(dt, dd, grande) {
  return el('div', { class: grande ? 'grande' : null }, el('dt', null, dt), el('dd', null, dd));
}

function opcoesComparativo(mod, nEscolhido) {
  const candidatos = mod.maxParcelas <= 8 ? [1, 2, 4, 8] : [12, 24, 36, 48, 60];
  const s = new Set(candidatos.filter(n => n <= mod.maxParcelas));
  s.add(nEscolhido);
  return [...s].sort((a, b) => a - b);
}

function renderResultado(mod, entradas, nParcelas, r) {
  const alvo = $('#resultado');
  alvo.textContent = '';
  estado.ultimoResultado = { mod, entradas, nParcelas, r };

  const dataConsolid = mod.usaReferencia === false ? entradas.venc : entradas.ref;
  const nEnt = (r.parcelasEntrada && r.parcelasEntrada.length) || 0;
  const rotuloTotal = mod.modoTransacao
    ? ('Total pago (entrada ' + nEnt + '× + saldo ' + nParcelas + '×)')
    : ('Total pago em ' + nParcelas + ' parcela(s)');

  // resumo da consolidação
  alvo.append(el('div', { class: 'painel' },
    el('h2', null, 'Consolidação do débito — ' + mod.nome + ' (' + r.perfilLabel + ')'),
    el('p', { class: 'destaque-fonte' },
      'Vencimento: ' + dataBR(entradas.venc) + ' · Consolidação: ' + dataBR(dataConsolid) +
      ' · Impresso de simulação gerado localmente.'),
    el('div', { class: 'tabela-rolagem', tabindex: '0' }, el('table', null,
      el('tbody', null,
        r.breakdown.map(b => el('tr', null,
          el('td', null, b.rotulo),
          el('td', { class: b.valor < 0 ? 'entrada-destaque' : null }, dinheiro(b.valor))
        )),
        el('tr', { class: 'total' }, el('td', null, mod.modoTransacao ? 'Dívida após desconto (entrada + saldo)' : 'Valor consolidado'),
          el('td', null, dinheiro(r.consolidado)))
      )
    )),
    el('dl', { class: 'resumo' },
      linhaResumo(rotuloTotal, dinheiro(r.totalPago), true),
      linhaResumo('Juros do parcelamento (SELIC projetada)', dinheiro(r.jurosParcelamento)),
      linhaResumo('Parcela mínima da modalidade', dinheiro(r.minimoParcela)),
      mod.modoTransacao && r.metaTransacao
        ? linhaResumo('Desconto aplicado', dinheiro(r.descontoAplicado || 0))
        : null
    )
  ));

  // avisos legais/de projeção
  if (r.avisos.length) {
    alvo.append(el('div', { class: 'painel' },
      el('h2', null, '⚠️ Avisos e exigências da modalidade'),
      el('ul', { class: 'avisos' }, r.avisos.map(a => el('li', null, a)))
    ));
  }

  // tabela de entrada (transação)
  if (r.parcelasEntrada && r.parcelasEntrada.length) {
    alvo.append(el('div', { class: 'painel' },
      el('h2', null, 'Parcelas de entrada (' + r.parcelasEntrada.length + '×)'),
      el('div', { class: 'tabela-rolagem', tabindex: '0' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, 'Nº'), el('th', { scope: 'col' }, 'Mês'),
          el('th', { scope: 'col' }, 'Tipo'), el('th', { scope: 'col' }, 'Valor'),
          el('th', { scope: 'col' }, 'Saldo da entrada'))),
        el('tbody', null, r.parcelasEntrada.map(p => el('tr', null,
          el('td', null, String(p.k)), el('td', null, rotuloMes(p.mes)),
          el('td', null, 'Entrada'), el('td', null, dinheiro(p.valor)),
          el('td', null, dinheiro(p.saldoApos))
        ))),
        el('tbody', null, el('tr', { class: 'total' },
          el('td', null, 'Total entrada'), el('td', null, ''), el('td', null, ''),
          el('td', null, dinheiro(r.entradaTotal || 0)), el('td', null, '')))
      ))
    ));
  }

  // tabela de parcelas
  alvo.append(el('div', { class: 'painel' },
    el('h2', null,
      r.isReparcel
        ? ('Tabela do reparcelamento (' + nParcelas + '× · 1ª a ' + pct(r.reparcelPct) + ')')
        : (mod.modoTransacao ? ('Tabela do saldo parcelado (' + nParcelas + '×)') : ('Tabela de parcelas (' + nParcelas + '×)'))),
    el('div', { class: 'tabela-rolagem', tabindex: '0' }, el('table', null,
      el('thead', null, el('tr', null,
        el('th', { scope: 'col' }, 'Nº'), el('th', { scope: 'col' }, 'Mês'),
        el('th', { scope: 'col' }, 'Juros SELIC'), el('th', { scope: 'col' }, 'Valor da parcela'),
        el('th', { scope: 'col' }, 'Saldo devedor'))),
      el('tbody', null, r.parcelas.map(p => el('tr', null,
        el('td', null, String(p.k) + (p.tipo === 'reparcel-entrada' ? ' · 1ª' : '')),
        el('td', null, rotuloMes(p.mes)),
        el('td', null, pct(p.jurosPercent)), el('td', null, dinheiro(p.valor)),
        el('td', null, dinheiro(p.saldoApos))
      ))),
      el('tbody', null, el('tr', { class: 'total' },
        el('td', null, 'Total'), el('td', null, ''), el('td', null, ''),
        el('td', null, dinheiro(r.totalPago)), el('td', null, '')))
    ))
  ));

  // comparativo entre quantidades de parcelas
  const linhas = [];
  for (const n of opcoesComparativo(mod, nParcelas)) {
    const rc = (n === nParcelas) ? r : calcular(mod, entradas, n);
    if (rc.erros && rc.erros.length) continue; // opção inválida p/ este débito (ex.: abaixo da parcela mínima)
    const pFirst = (rc.parcelas && rc.parcelas.length) ? rc.parcelas[0].valor
      : ((rc.parcelasEntrada && rc.parcelasEntrada[0]) ? rc.parcelasEntrada[0].valor : 0);
    const pLast = (rc.parcelas && rc.parcelas.length) ? rc.parcelas[rc.parcelas.length - 1].valor : pFirst;
    linhas.push(el('tr', null,
      el('td', null, n + '×' + (n === nParcelas ? ' (escolhida)' : '')),
      el('td', null, dinheiro(pFirst)),
      el('td', null, dinheiro(pLast)),
      el('td', null, dinheiro(rc.totalPago)),
      el('td', null, dinheiro(rc.jurosParcelamento))
    ));
  }
  alvo.append(el('div', { class: 'painel' },
    el('h2', null, 'Comparativo de opções'),
    el('div', { class: 'tabela-rolagem', tabindex: '0' }, el('table', null,
      el('thead', null, el('tr', null,
        el('th', { scope: 'col' }, 'Parcelas'), el('th', { scope: 'col' }, '1ª parcela'),
        el('th', { scope: 'col' }, 'Última parcela'), el('th', { scope: 'col' }, 'Total pago'),
        el('th', { scope: 'col' }, 'Juros embutidos'))),
      el('tbody', null, linhas)
    )),
    el('p', { class: 'destaque-fonte' }, 'Opções fora das exigências da modalidade (ex.: parcela abaixo do mínimo) não são exibidas.')
  ));

  alvo.append(el('p', { class: 'destaque-fonte' },
    'Simulação local · parcelamento.contbit.tax v' + APP_VERSAO +
    ' — não é documento oficial e não foi transmitida a nenhum órgão.'));
  renderPainelComparacao();
}

/* ---------- comparação em memória (máx. 3, só na sessão) ---------- */
function rotuloComp(item) {
  const t = item.mod.modoTransacao
    ? (item.mod.nome + ' · ent.' + (item.entradas.nEntrada || 1) + '× + ' + item.nParcelas + '×')
    : (item.mod.nome + ' · ' + item.nParcelas + '×');
  return t + ' · ' + dinheiro(item.r.totalPago);
}

function renderPainelComparacao() {
  const painel = $('#painel-comparacao');
  const lista = $('#lista-comparacao');
  const tab = $('#tabela-comparacao');
  if (!painel) return;
  if (!estado.comparacoes.length) {
    painel.hidden = true;
    return;
  }
  painel.hidden = false;
  lista.textContent = '';
  estado.comparacoes.forEach((c, i) => {
    lista.append(el('span', null, (i + 1) + '. ' + rotuloComp(c)));
  });
  tab.textContent = '';
  tab.append(el('table', null,
    el('thead', null, el('tr', null,
      el('th', null, '#'), el('th', null, 'Modalidade'), el('th', null, 'Perfil'),
      el('th', null, 'Consolidado'), el('th', null, 'Total pago'), el('th', null, 'Juros parc.'),
      el('th', null, '1ª prest. saldo'))),
    el('tbody', null, estado.comparacoes.map((c, i) => {
      const p0 = (c.r.parcelas && c.r.parcelas[0]) ? c.r.parcelas[0].valor
        : (c.r.parcelasEntrada && c.r.parcelasEntrada[0] ? c.r.parcelasEntrada[0].valor : 0);
      return el('tr', null,
        el('td', null, String(i + 1)),
        el('td', null, c.mod.nome),
        el('td', null, c.r.perfilLabel),
        el('td', null, dinheiro(c.r.consolidado)),
        el('td', null, dinheiro(c.r.totalPago)),
        el('td', null, dinheiro(c.r.jurosParcelamento)),
        el('td', null, dinheiro(p0))
      );
    }))
  ));
}

function guardarComparacao() {
  const u = estado.ultimoResultado;
  if (!u) {
    $('#status-app').textContent = 'Calcule uma simulação antes de guardar para comparar.';
    return;
  }
  if (estado.comparacoes.length >= 3) {
    estado.comparacoes.shift();
  }
  // cópia rasa dos objetos numéricos (sem DOM)
  estado.comparacoes.push({
    mod: u.mod,
    entradas: u.entradas,
    nParcelas: u.nParcelas,
    r: u.r
  });
  $('#status-app').textContent =
    'Cenário guardado na memória desta sessão (' + estado.comparacoes.length + '/3). Nada foi enviado a servidor.';
  renderPainelComparacao();
}

/* ---------- eventos do wizard ---------- */
$('#form-simulacao').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const mod = estado.modulo;
  if (!mod) return;
  const entradas = lerEntradas(mod);
  const nParcelas = Number($("#f-parcelas").value);
  const r = Number.isSafeInteger(nParcelas)
    ? calcular(mod, entradas, nParcelas)
    : { erros: ['Informe uma quantidade inteira de parcelas.'] };
  const listaErros = $('#lista-erros');
  if (r.erros.length) {
    listaErros.textContent = '';
    r.erros.forEach(e2 => listaErros.append(el('li', null, e2)));
    listaErros.hidden = false;
    listaErros.focus();
    return;
  }
  listaErros.hidden = true;
  renderResultado(mod, entradas, nParcelas, r);
  irParaEtapa(3);
});

$('#btn-voltar-1').addEventListener('click', () => irParaEtapa(1));
$('#btn-voltar-2').addEventListener('click', () => irParaEtapa(2));
$('#btn-nova').addEventListener('click', () => irParaEtapa(1));
$('#btn-imprimir').addEventListener('click', () => window.print()); // PDF local via diálogo do navegador — sem upload
$('#btn-guardar-comp').addEventListener('click', guardarComparacao);
$('#btn-limpar-comp').addEventListener('click', () => {
  estado.comparacoes = [];
  renderPainelComparacao();
  $('#status-app').textContent = 'Comparações da sessão removidas.';
});

/* ---------- tema claro/escuro ---------- */
function aplicarTema(tema) {
  document.documentElement.setAttribute('data-tema', tema);
  const escuro = tema === 'escuro' ||
    (tema !== 'claro' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const btn = $('#btn-tema');
  btn.textContent = escuro ? '☀️ Tema claro' : '🌙 Tema escuro';
  btn.setAttribute('aria-pressed', String(escuro));
}
$('#btn-tema').addEventListener('click', () => {
  const atual = document.documentElement.getAttribute('data-tema');
  const escuroAgora = atual === 'escuro' ||
    (atual !== 'claro' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const novo = escuroAgora ? 'claro' : 'escuro';
  try { localStorage.setItem(CHAVE_TEMA, novo); } catch (e) { /* preferência opcional */ }
  aplicarTema(novo);
});

/* ---------- limpar dados locais ---------- */
$('#btn-limpar-dados').addEventListener('click', () => {
  try {
    localStorage.removeItem(CHAVE_TEMA);
    localStorage.removeItem(CHAVE_ULTIMO);
  } catch (e) { /* nada a limpar */ }
  aplicarTema('');
  montarCartoes();
  $('#status-app').textContent =
    'Preferências de tema e último módulo removidas.';
});

/* ---------- modais (SELIC e changelog) ---------- */
function abrirModal(id) { $(id).showModal(); }
document.querySelectorAll('dialog [data-fechar]').forEach(b =>
  b.addEventListener('click', () => b.closest('dialog').close()));

$('#link-selic').addEventListener('click', (ev) => {
  ev.preventDefault();
  const c = $('#conteudo-modal-selic');
  c.textContent = '';
  const meta = window.SELIC_TABELA.meta;
  c.append(el('p', null, 'Fonte: ' + meta.fonte));
  c.append(el('p', null, 'Atualizada em: ' + meta.atualizadoEm));
  c.append(el('p', { class: 'destaque-fonte' }, meta.observacao));
  const chaves = Object.keys(window.SELIC_TABELA.taxas).sort().reverse();
  c.append(el('div', { class: 'tabela-rolagem', tabindex: '0' }, el('table', null,
    el('thead', null, el('tr', null, el('th', null, 'Mês'), el('th', null, 'Taxa (%)'))),
    el('tbody', null, chaves.map(k => el('tr', null,
      el('td', null, k),
      el('td', null, window.SELIC_TABELA.taxas[k].toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
    )))
  )));
  abrirModal('#modal-selic');
});

$('#link-log').addEventListener('click', (ev) => {
  ev.preventDefault();
  const c = $('#conteudo-modal-log');
  c.textContent = '';
  for (const v of CHANGELOG) {
    c.append(el('h3', null, 'v' + v.versao + ' — ' + v.data));
    c.append(el('ul', null, v.itens.map(i => el('li', null, i))));
  }
  abrirModal('#modal-log');
});

/* ---------- inicialização ---------- */
$('#versao-app').textContent = 'v' + APP_VERSAO;
(function () {
  const meta = window.SELIC_TABELA.meta;
  $('#info-selic').textContent =
    '📈 Tabela SELIC local: atualizada em ' + meta.atualizadoEm + ' · ' + meta.fonte +
    '. Taxas mudam mensalmente — confira antes de decidir.';
})();
let temaSalvo = '';
try { temaSalvo = localStorage.getItem(CHAVE_TEMA) || ''; } catch (e) { /* sem localStorage */ }
aplicarTema(temaSalvo);
montarCartoes();
irParaEtapa(1, false);
})();
