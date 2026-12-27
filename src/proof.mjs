import {generateKeyPairSync,sign,verify} from "node:crypto";
// Signed execution proof: Ed25519 signature over the hash-chained
// trace proof. Anyone with the public key verifies; tamper fails.
// Secret key stays with its owner, never in the proof bundle.
export function createIdentity(){
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  return {
    publicKey:publicKey.export({type:"spki",format:"pem"}),
    privateKey:privateKey.export({type:"pkcs8",format:"pem"}),
  };
}
export function signProof({proof,program,status},identity){
  const payload=JSON.stringify({proof,program,status});
  const signature=sign(null,Buffer.from(payload),identity.privateKey)
    .toString("base64");
  return {proof,program,status,signature,publicKey:identity.publicKey,
    algorithm:"Ed25519"};
}
export function verifySignedProof(bundle){
  try{
    const payload=JSON.stringify({proof:bundle.proof,
      program:bundle.program,status:bundle.status});
    return verify(null,Buffer.from(payload),bundle.publicKey,
      Buffer.from(bundle.signature,"base64"));
  }catch{return false;}
}
