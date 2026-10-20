import {test,expect} from "@playwright/test";
const enabled=Boolean(process.env.E2E_LOCAL_DOCTOR_PASSWORD&&process.env.E2E_LOCAL_STUDENT_PASSWORD);
test("local Doctor and Student accounts complete a real database attendance workflow",async({browser,baseURL})=>{
  test.skip(!enabled,"Requires explicitly provided local-demo test passwords.");
  test.setTimeout(120000);
  const doctorContext=await browser.newContext(),studentContext=await browser.newContext();
  const doctor=await doctorContext.newPage(),student=await studentContext.newPage();
  const origin=baseURL!;
  try{
    for(const [page,email,password]of [[doctor,"dr.gala@gmail.com",process.env.E2E_LOCAL_DOCTOR_PASSWORD!],[student,"student.demo@example.edu",process.env.E2E_LOCAL_STUDENT_PASSWORD!]]as const){
      await page.goto("/demo");
      await page.getByLabel("University email",{exact:true}).fill(email);
      await page.getByLabel("Password",{exact:true}).fill(password);
      await page.getByRole("button",{name:"Sign in",exact:true}).click();
      await expect(page).toHaveURL(/\/demo\/(doctor|student)\/dashboard/,{timeout:60000});
      await expect(page.getByText("Welcome back",{exact:false})).toBeVisible();
    }
    const state=await doctor.request.get("/api/demo");
    expect(state.ok()).toBe(true);
    const data=await state.json();
    const create=await doctor.request.post("/api/demo",{headers:{Origin:origin},data:{action:"create",course_id:data.courses[0].id,title:"QA local demo workflow",scheduled_at:new Date().toISOString(),duration_minutes:60,late_after_minutes:10}});
    expect(create.ok()).toBe(true);
    const {id}=await create.json();
    expect((await doctor.request.post("/api/demo",{headers:{Origin:origin},data:{action:"start",id}})).ok()).toBe(true);
    const qr=await doctor.request.post("/api/demo",{headers:{Origin:origin},data:{action:"qr",id}});
    const {url}=await qr.json();
    await student.goto(url);
    await student.getByRole("button",{name:"Confirm attendance",exact:true}).click();
    await expect(student.getByRole("heading",{name:"Attendance recorded",exact:true})).toBeVisible();
    await student.reload();
    await student.getByRole("button",{name:"Confirm attendance",exact:true}).click();
    await expect(student.getByText("Attendance already recorded for this lecture.",{exact:true})).toBeVisible();
    const forbidden=await student.request.post("/api/demo",{headers:{Origin:origin},data:{action:"start",id}});
    expect(forbidden.status()).toBe(403);
    const studentState=await (await student.request.get("/api/demo")).json();
    expect(studentState.records.filter((r:{title:string})=>r.title==="QA local demo workflow")).toHaveLength(1);
    expect((await doctor.request.post("/api/demo",{headers:{Origin:origin},data:{action:"close",id}})).ok()).toBe(true);
    await student.reload();
    await expect(student.getByText("Attendance is closed or paused for this lecture.",{exact:true})).toBeVisible();
    await doctor.goto("/demo/doctor/dashboard");
    await expect(doctor.getByText("Welcome back",{exact:false})).toBeVisible();
    await doctor.screenshot({path:"test-results/local-doctor.png",fullPage:true,caret:"initial"});
    expect((await doctor.request.post("/api/demo",{headers:{Origin:origin},data:{action:"logout"}})).ok()).toBe(true);
    expect((await doctor.request.get("/api/demo")).status()).toBe(401);
  }finally{await doctorContext.close();await studentContext.close();}
});
