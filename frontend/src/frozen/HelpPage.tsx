const SECTIONS = [
  ["record", "What a record is"],
  ["search", "Search and filters"],
  ["figure", "Read the diagrams"],
  ["metrics", "Pair counts"],
  ["function", "Function and evidence"],
  ["limits", "Limits of the data"],
] as const;

export function HelpPage() {
  return (
    <main className="content-section simple-page help-page">
      <div className="section-title">
        <p className="kicker">Guide</p>
        <h1>Help</h1>
        <p>How the records are built, how to read the diagrams and what each number counts.</p>
      </div>
      <div className="help-layout">
        <nav className="help-toc" aria-label="Help contents">
          {SECTIONS.map(([id, name]) => (
            <button
              key={id}
              type="button"
              onClick={() => document.getElementById("help-" + id)?.scrollIntoView({ behavior: "smooth" })}
            >
              {name}
            </button>
          ))}
        </nav>
        <div>
          <section id="help-record">
            <h2>What a record is</h2>
            <p>
              A record compares two structural states, A and B, of one RNA. It names the trigger, the source of each
              structure, the range the two states share, the pair changes and the supporting literature.
            </p>
            <p>
              A structure source can be an experimental structure, probing inference, computation or an unverified
              source. It describes the whole state and is not a judgement on each pair.
            </p>
            <p>
              Long molecules are split into segments around the changed pairs. A segment is a window on the same
              record: it shares the record's function and evidence.
            </p>
          </section>
          <section id="help-search">
            <h2>Search and filters</h2>
            <p>
              The search field matches record IDs, names, aliases, gene, organism, Rfam, PDB, trigger and citation
              metadata. Type two characters to see matching records, then pick one or press Enter for the full list.
            </p>
            <p>
              The sequence field matches a literal stretch of the reference sequence. It ignores case and does not
              convert T to U. It is a lookup and computes no similarity or alignment.
            </p>
            <p>Applied filters appear as tags under the form. CSV and JSON exports use the same filters on every page.</p>
            <p>
              The Atlas page draws every record on one screen and moves them from State A to State B together. Group or
              filter the drawings by function evidence, RNA type or trigger, and choose one to open its record. Frames
              between the two states are an illustration.
            </p>
          </section>
          <section id="help-figure">
            <h2>Read the diagrams</h2>
            <ul>
              <li><i className="key-pair" /> A solid rose line is a normal base pair.</li>
              <li>
                <i className="key-pair knot" /> A paler dashed line is a pseudoknot pair. The largest set of pairs that
                do not cross stays solid and the pairs crossing it are dashed.
              </li>
              <li><i className="key-chain" /> The backbone is drawn in indigo, with another colour for each further chain.</li>
              <li>A dashed grey segment bridges positions that the record leaves out.</li>
              <li>
                5′ and 3′ mark the chain ends. Numbers are the record's reference positions for the whole molecule, so a
                segment keeps them; depending on the record they follow a reference sequence, the authors' numbering or
                the construct. They get denser as you zoom in.
              </li>
              <li>Noncanonical pairs are not drawn. They stay in the downloads and in the “All pairs” counts.</li>
              <li>
                Coloured bands on the backbone mark changed sites: gold for a partner switch, green for paired only
                in B and orange for paired only in A.
              </li>
            </ul>
            <p>
              The two states are laid out independently, so compare them by chain and position. Click a base or a
              changed interval to zoom both diagrams to the same residues. Ctrl with the mouse wheel zooms, dragging
              pans and Escape resets the view. Linked positions share a chain role and reference number; the numbers
              in a diagram count bases in that state, excluding chain breaks.
            </p>
            <p>
              Dot-bracket notation shows normal pairs with one partner per base. An ampersand separates chains or
              discontinuous blocks. A dot can also mark a site outside the shared range. N is an unknown base. In a few long
              molecules the notation puts more pairs in [ ] than the diagram dashes.
            </p>
          </section>
          <section id="help-metrics">
            <h2>Pair counts</h2>
            <p>
              A normal pair is A–U, G–C or G–U with cis Watson–Crick geometry or undetermined geometry. Pairs are
              matched between states by chain role and reference number. Only pairs with both ends in the range
              recorded for both states are counted.
            </p>
            <dl>
              <div><dt>Δbp</dt><dd>Normal pairs present in exactly one state (gained plus lost).</dd></div>
              <div><dt>Δext</dt><dd>The same difference over all adopted pairs, noncanonical ones included.</dd></div>
              <div><dt>Normalized Δbp</dt><dd>Δbp divided by the number of normal pairs found in either state.</dd></div>
              <div><dt>Gained and lost</dt><dd>Pairs only in B and pairs only in A. In unordered records they read “B only” and “A only”.</dd></div>
              <div><dt>Shared</dt><dd>Normal pairs present in both states.</dd></div>
            </dl>
            <p>
              Most records are compared at element level. Their counts are differences between recorded pair sets
              and do not mean that every pair was tested experimentally.
            </p>
          </section>
          <section id="help-function">
            <h2>Function and evidence</h2>
            <dl>
              <div><dt>Tested</dt><dd>A functional difference between the states was measured.</dd></div>
              <div><dt>Inferred</dt><dd>A difference is proposed but was not measured.</dd></div>
              <div><dt>Not tested</dt><dd>No functional comparison is recorded. This does not show that function is unchanged.</dd></div>
            </dl>
            <p>
              The direction (increase, decrease or switch) describes State B relative to State A. An empty effect size
              does not mean that there was no change or that the source reports no number.
            </p>
            <p>An evidence entry may carry a structure grade, a function grade or both.</p>
            <dl>
              <div><dt>S1</dt><dd>Experimentally determined structure.</dd></div>
              <div><dt>S2</dt><dd>Experimental probing, such as SHAPE or DMS.</dd></div>
              <div><dt>S3</dt><dd>Conformation proposed only.</dd></div>
              <div><dt>F1</dt><dd>Function measured in vivo.</dd></div>
              <div><dt>F2</dt><dd>Function measured in vitro.</dd></div>
              <div><dt>F3</dt><dd>Binding or conformational change only. It does not count as functional evidence.</dd></div>
            </dl>
          </section>
          <section id="help-limits">
            <h2>Limits of the data</h2>
            <ul>
              <li>Pairs are not individually verified. A missing pair is not evidence that two bases never pair.</li>
              <li>Some records compare only the part of the molecule that both states cover.</li>
              <li>A few records differ only in noncanonical pairs, so their Δbp is 0.</li>
              <li>The data package gives descriptions and functional phrases in Chinese and English, and this site shows the English. A record's JSON download holds both; the English fields end in _en.</li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
