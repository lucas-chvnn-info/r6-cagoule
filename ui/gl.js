// Programmes WebGL compilés sans bloquer l'interface.

/**
 * Programme WebGL préparé en arrière-plan par la carte graphique : l'interface n'attend pas.
 * `attributs` : noms dans l'ordre de leurs emplacements. `pret()` → vrai une fois utilisable ; lève une erreur s'il est refusé.
 */
export function programmeGl(gl, sommets, pixels, attributs) {
  const p = gl.createProgram(), arriere = gl.getExtension('KHR_parallel_shader_compile'), o = { p, u: null };
  const morceaux = [[gl.VERTEX_SHADER, sommets], [gl.FRAGMENT_SHADER, pixels]].map(([type, source]) => {
    const x = gl.createShader(type);
    gl.shaderSource(x, source);
    gl.compileShader(x);
    gl.attachShader(p, x);
    return x;
  });
  attributs.forEach((nom, i) => gl.bindAttribLocation(p, i, nom));
  gl.linkProgram(p);
  o.pret = () => {
    if (o.u) return true;
    if (arriere && !gl.isContextLost() && !gl.getProgramParameter(p, arriere.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || morceaux.map((x) => gl.getShaderInfoLog(x)).join(' ') || '3D indisponible');
    o.u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; o.u[n] = gl.getUniformLocation(p, n); }
    return true;
  };
  return o;
}
