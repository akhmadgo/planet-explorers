# see.sh out.jpg name name ...  stacks sheets
cd "$(dirname "$0")/work"; o=$1; shift; i=(); f=""; n=0; for a in "$@"; do i+=(-i try-$a.jpg); f="$f[$n]scale=1500:-1,setsar=1,drawbox=0:0:1500:3:red:fill[v$n];"; n=$((n+1)); done; l=""; for ((k=0;k<n;k++)); do l="$l[v$k]"; done
if [ $n = 1 ]; then ffmpeg -v error -y "${i[@]}" -vf scale=1500:-1 -q:v 3 $o; else ffmpeg -v error -y "${i[@]}" -filter_complex "$f${l}vstack=$n" -q:v 3 $o; fi
