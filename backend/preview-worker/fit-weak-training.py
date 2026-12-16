# Experimental fit only: never score the training set as independent evaluation.
import json, os, pathlib
import numpy as np
import lightgbm as lgb
base=pathlib.Path(os.environ["RUNNER_TEMP"])
data=json.loads((base/"v50-weak-training.json").read_text())
rows=data["rows"]
assert len(rows)>0 and len(rows)==data["summary"]["samples"] and len({r["id"] for r in rows})==len(rows)
assert all(r["weight"]>0 and not r["formalTrainingApproved"] for r in rows)
keys=data["featureKeys"]
X=np.array([[r["features"][k] for k in keys] for r in rows],dtype=float)
y=np.array([r["label"] for r in rows])
w=np.array([r["weight"] for r in rows],dtype=float)
assert np.isfinite(X).all() and np.isfinite(w).all() and len(set(y))==2
d=lgb.Dataset(X,label=y,weight=w,feature_name=keys)
model=lgb.train({"objective":"binary","learning_rate":0.05,"num_leaves":4,"min_data_in_leaf":4,"min_sum_hessian_in_leaf":0.05,"max_depth":2,"verbosity":-1,"num_threads":1,"seed":16,"deterministic":True,"force_col_wise":True},d,num_boost_round=12)
model.save_model(str(base/"v50-experimental-lightgbm.txt"))
assert lgb.Booster(model_file=str(base/"v50-experimental-lightgbm.txt")).num_trees()>0
report={"status":"experimental-fit-complete","rowsUsed":len(rows),"positive":int(y.sum()),"negative":int(len(y)-y.sum()),"distinctDays":len(set(r["group"] for r in rows)),"numTrees":model.num_trees(),"independentAccuracy":None,"formalPromotion":False,"notes":"All weak labels fitted; no held-out evaluation, no operational deployment."}
(base/"v50-experimental-fit.json").write_text(json.dumps(report,indent=2))
print(json.dumps(report))
