from fastapi import FastAPI, Request, Form, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
import requests
import json 
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import uvicorn
from typing import Optional
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Initialize FastAPI app
app = FastAPI(title="GitHub Branch Commit Dashboard", version="1.0")

# Mount static files and templates
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# GitHub Token (optional, for higher rate limits)
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "")

def get_session():
    """Create a requests session with GitHub token if available."""
    session = requests.Session()
    if GITHUB_TOKEN:
        session.headers.update({
            'Authorization': f'token {GITHUB_TOKEN}',
            'Accept': 'application/vnd.github.v3+json'
        })
    return session

def extract_owner_repo(repo_url: str) -> str:
    """Extract owner/repo from GitHub URL."""
    if repo_url.endswith('.git'):
        repo_url = repo_url[:-4]
    
    if 'github.com/' not in repo_url:
        raise ValueError("Invalid GitHub URL")
    
    return repo_url.split('github.com/')[-1]

async def get_all_branches(repo_url: str):
    """Get all branches from a GitHub repository."""
    try:
        owner_repo = extract_owner_repo(repo_url)
        session = get_session()
        
        # Get repository info
        repo_response = session.get(f"https://api.github.com/repos/{owner_repo}")
        if repo_response.status_code != 200:
            raise HTTPException(status_code=repo_response.status_code, 
                              detail=f"Failed to fetch repo: {repo_response.json().get('message', 'Unknown error')}")
        
        repo_data = repo_response.json()
        default_branch = repo_data.get("default_branch", "main")
        
        # Get all branches
        branches_response = session.get(
            f"https://api.github.com/repos/{owner_repo}/branches",
            params={"per_page": 100}
        )
        
        if branches_response.status_code != 200:
            raise HTTPException(status_code=branches_response.status_code,
                              detail=f"Failed to fetch branches: {branches_response.json().get('message', 'Unknown error')}")
        
        branches_data = branches_response.json()
        
        # Process branches
        branches_list = []
        for branch in branches_data:
            branches_list.append({
                "name": branch["name"],
                "is_default": branch["name"] == default_branch
            })
        
        return {
            "branches": branches_list,
            "default_branch": default_branch
        }
        
    except requests.exceptions.RequestException as e:
        raise HTTPException(status_code=500, detail=f"Network error: {str(e)}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

async def get_branch_commits_timeline(repo_url: str, branch_name: str, days: int = 30):
    """Get commits timeline for a specific branch."""
    try:
        owner_repo = extract_owner_repo(repo_url)
        session = get_session()
        
        # Calculate date range
        since_dt = datetime.now(timezone.utc) - timedelta(days=days)
        since_iso = since_dt.isoformat()
        
        # Get commits with pagination
        commits_by_date = defaultdict(list)
        all_commits = []
        page = 1
        
        while True:
            commits_url = (
                f"https://api.github.com/repos/{owner_repo}/commits"
                f"?sha={branch_name}&since={since_iso}&per_page=100&page={page}"
            )
            
            commits_response = session.get(commits_url)
            if commits_response.status_code != 200:
                raise HTTPException(status_code=commits_response.status_code,
                                  detail=f"Failed to fetch commits: {commits_response.json().get('message', 'Unknown error')}")
            
            commit_list = commits_response.json()
            
            if not commit_list:
                break
            
            for commit in commit_list:
                try:
                    commit_date = commit["commit"]["author"]["date"][:10]  # YYYY-MM-DD
                    
                    commit_info = {
                        "sha": commit["sha"][:7],
                        "message": commit["commit"]["message"].split("\n")[0],
                        "author": commit["commit"]["author"]["name"],
                        "date": commit["commit"]["author"]["date"],
                        "date_short": commit_date,
                        "html_url": commit["html_url"]
                    }
                    
                    commits_by_date[commit_date].append(commit_info)
                    all_commits.append(commit_info)
                    
                except KeyError:
                    continue  # Skip malformed commits
            
            if len(commit_list) < 100:
                break
                
            page += 1
        
        # Generate timeline data for chart
        timeline_data = []
        current_date = since_dt.date()
        end_date = datetime.now(timezone.utc).date()
        
        while current_date <= end_date:
            date_str = current_date.isoformat()
            timeline_data.append({
                "date": date_str,
                "commits_count": len(commits_by_date.get(date_str, []))
            })
            current_date += timedelta(days=1)
        
        return {
            "branch": branch_name,
            "total_commits": len(all_commits),
            "commits": all_commits,
            "timeline": timeline_data,
            "commits_by_date": dict(commits_by_date),
            "since_date": since_iso[:10],
            "to_date": datetime.now(timezone.utc).date().isoformat(),
            "days_analyzed": days
        }
        
    except requests.exceptions.RequestException as e:
        raise HTTPException(status_code=500, detail=f"Network error: {str(e)}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

async def get_multiple_branches_timeline(repo_url: str, branch_names: list, days: int = 30):
    """Get timeline data for multiple branches."""
    try:
        branch_data_list = []
        
        for branch_name in branch_names:
            try:
                branch_data = await get_branch_commits_timeline(repo_url, branch_name, days)
                branch_data_list.append(branch_data)
            except Exception as e:
                print(f"Error fetching data for branch {branch_name}: {e}")
                continue
        
        return {
            "repo_url": repo_url,
            "branches": branch_data_list,
            "total_branches": len(branch_data_list),
            "days_analyzed": days
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# ===== API Endpoints =====

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    """Render the main dashboard page."""
    return templates.TemplateResponse("index.html", {"request": request})

@app.post("/api/get_all_branches")
async def fetch_all_branches(repo_url: str = Form(...)):
    """Get all branches from a repository."""
    try:
        data = await get_all_branches(repo_url)
        return JSONResponse(content=data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/get_branch_timeline")
async def fetch_branch_timeline(
    repo_url: str = Form(...),
    branch_name: str = Form(...),
    days: int = Form(30)
):
    """Get timeline data for a specific branch."""
    try:
        data = await get_branch_commits_timeline(repo_url, branch_name, days)
        return JSONResponse(content=data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/get_multiple_branches_timeline")
async def fetch_multiple_branches_timeline(
    repo_url: str = Form(...),
    branch_names: str = Form(...),  # JSON array string
    days: int = Form(30)
):
    """Get timeline data for multiple branches."""
    try:
        branches = json.loads(branch_names)
        data = await get_multiple_branches_timeline(repo_url, branches, days)
        return JSONResponse(content=data)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid branch_names format. Expected JSON array.")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/health")
async def health_check():
    """Health check endpoint."""
    return JSONResponse(content={
        "status": "healthy",
        "timestamp": datetime.now().isoformat(),
        "github_rate_limit": "Configured" if GITHUB_TOKEN else "Unconfigured"
    })

# ===== Export Endpoints =====

@app.get("/api/export/branch_data")
async def export_branch_data(
    repo_url: str,
    branch_name: str,
    days: int = 30
):
    """Export branch data as JSON."""
    try:
        data = await get_branch_commits_timeline(repo_url, branch_name, days)
        
        # Generate filename
        repo_name = extract_owner_repo(repo_url).replace('/', '_')
        filename = f"{repo_name}_{branch_name}_commits.json"
        
        # Return as downloadable JSON
        return JSONResponse(
            content=data,
            headers={
                "Content-Disposition": f"attachment; filename={filename}",
                "Content-Type": "application/json"
            }
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/export/multi_branch_data")
async def export_multi_branch_data(
    repo_url: str,
    branch_names: str,
    days: int = 30
):
    """Export multiple branches data as JSON."""
    try:
        branches = json.loads(branch_names)
        data = await get_multiple_branches_timeline(repo_url, branches, days)
        
        # Generate filename
        repo_name = extract_owner_repo(repo_url).replace('/', '_')
        filename = f"{repo_name}_multi_branch_commits.json"
        
        # Return as downloadable JSON
        return JSONResponse(
            content=data,
            headers={
                "Content-Disposition": f"attachment; filename={filename}",
                "Content-Type": "application/json"
            }
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# ===== Main Application Entry =====

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        log_level="info"
    )